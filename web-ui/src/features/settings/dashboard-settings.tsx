import { useEffect, useReducer, useState, type Ref } from 'react';
import {
  getDashboardConcurrency,
  getDashboardSettingsProjects,
  getSession,
  restartDashboardDaemon,
  saveDashboardConcurrency,
  type SettingsProject,
} from '../../../public/api.js';
import { ProjectYamlEditor } from './project-yaml-editor.js';
import { TooltipHint } from '../../shared/tooltip-hint.js';

type Feedback = { kind: 'error' | 'success'; message: string };

export function DashboardSettings({ headingRef, onRestarted }: {
  headingRef: Ref<HTMLHeadingElement>;
  onRestarted: () => void;
}) {
  const [version, reload] = useReducer((current: number) => current + 1, 0);
  const [projects, setProjects] = useState<readonly SettingsProject[]>();
  const [project, setProject] = useState('');
  const [listError, setListError] = useState<string>();
  const [restarting, setRestarting] = useState(false);
  const [restartFeedback, setRestartFeedback] = useState<Feedback>();
  const [saving, setSaving] = useState(false);
  const [configVersion, reloadConfig] = useReducer((current: number) => current + 1, 0);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await getSession(controller.signal);
        const { projects } = await getDashboardSettingsProjects(controller.signal);
        if (controller.signal.aborted) return;
        setProjects(projects);
        setProject(projects[0]?.id ?? '');
      } catch (error) {
        if (!controller.signal.aborted) setListError(errorMessage(error, 'Could not load the project list.'));
      }
    })();
    return () => controller.abort();
  }, [version]);

  async function restart() {
    if (restarting || saving) return;
    setRestarting(true);
    setRestartFeedback(undefined);
    try {
      await restartDashboardDaemon();
      onRestarted();
      setRestartFeedback({ kind: 'success', message: 'The background service restarted.' });
    } catch (error) {
      setRestartFeedback({ kind: 'error', message: errorMessage(error, 'Could not restart the background service.') });
    } finally { setRestarting(false); }
  }

  return <section className="dashboard-settings" aria-labelledby="settings-heading">
    <header className="heading"><h1 id="settings-heading" tabIndex={-1} ref={headingRef}>Settings</h1></header>
    <div className="settings-content">
      <section className="settings-group" aria-labelledby="settings-projects-heading">
        <h2 id="settings-projects-heading">Projects</h2>
        {projects === undefined
          ? listError === undefined ? <p role="status">Loading projects…</p> : <>
            <p role="alert">{listError}</p>
            <div><button type="button" onClick={() => { setListError(undefined); reload(); }}>Retry</button></div>
          </>
          : projects.length === 0 ? <p>No registered projects.</p> : <>
            <select className="settings-project-picker" aria-labelledby="settings-projects-heading" value={project}
              disabled={saving || restarting} onChange={(event) => setProject(event.target.value)}>
              {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
            {project !== '' && <>
              <ProjectConcurrency key={`${project}:${configVersion}`} project={project} disabled={saving || restarting} onSaving={setSaving} />
              <ProjectYamlEditor key={project} project={project} disabled={saving || restarting} onSaved={reloadConfig} />
            </>}
          </>}
      </section>
      <section className="settings-group" aria-labelledby="settings-daemon-heading">
        <div className="scope settings-hinted-heading">
          <h2 id="settings-daemon-heading">Background service</h2>
          <TooltipHint label="About the background service">
            The background service manages TAKT conversations and assigns tasks. It keeps running when you close the browser.
          </TooltipHint>
        </div>
        <p id="settings-restart-description">Restart to reload startup settings. Chat submissions and progress updates pause during the restart. The concurrency limit takes effect as soon as you save it.</p>
        <div><button type="button" aria-describedby="settings-restart-description" disabled={saving || restarting} onClick={() => { void restart(); }}>
          {restarting ? 'Restarting…' : 'Restart background service'}
        </button></div>
        {restartFeedback !== undefined && <SettingsFeedback feedback={restartFeedback} />}
      </section>
    </div>
  </section>;
}

function ProjectConcurrency({ project, disabled, onSaving }: { project: string; disabled: boolean; onSaving: (saving: boolean) => void }) {
  const [version, reload] = useReducer((current: number) => current + 1, 0);
  const [settings, setSettings] = useState<{ concurrency: number | null; inputConcurrency: number }>();
  const saved = settings?.concurrency;
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const concurrency = Number(draft);
  const canSave = saved !== undefined && concurrency !== saved && Number.isInteger(concurrency)
    && concurrency >= 1 && concurrency <= 10 && !disabled;

  useEffect(() => {
    const controller = new AbortController();
    void getDashboardConcurrency(project, controller.signal).then((settings) => {
      if (controller.signal.aborted) return;
      setSettings(settings);
      setDraft(String(settings.inputConcurrency));
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setFeedback({ kind: 'error', message: errorMessage(error, 'Could not load settings.') });
    });
    return () => controller.abort();
  }, [project, version]);

  async function save() {
    if (!canSave) return;
    onSaving(true);
    setFeedback(undefined);
    try {
      const result = await saveDashboardConcurrency(project, concurrency);
      setSettings({ concurrency: result.concurrency, inputConcurrency: result.concurrency });
      setDraft(String(result.concurrency));
      setFeedback({ kind: 'success', message: 'Saved.' });
    } catch (error) {
      setFeedback({ kind: 'error', message: errorMessage(error, 'Could not save settings.') });
    } finally { onSaving(false); }
  }

  return <form className="settings-concurrency" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <label htmlFor="settings-concurrency">Concurrent tasks</label>
    <p id="settings-concurrency-description">
      <code>.takt/config.yaml</code>{saved === null ? ` has no configured limit (effective value: ${settings?.inputConcurrency})` : ''}
    </p>
    {saved === undefined
      ? feedback === undefined ? <p role="status">Loading settings…</p>
        : <div><button type="button" onClick={() => { setFeedback(undefined); reload(); }}>Retry</button></div>
      : <div className="scope">
        <input id="settings-concurrency" type="number" required min={1} max={10} step={1} value={draft}
          disabled={disabled} aria-describedby="settings-concurrency-description"
          onChange={(event) => { setDraft(event.target.value); setFeedback(undefined); }} />
        <button className="primary" type="submit" disabled={!canSave}>Save</button>
      </div>}
    {feedback !== undefined && <SettingsFeedback feedback={feedback} />}
  </form>;
}

function SettingsFeedback({ feedback }: { feedback: Feedback }) {
  return <p className="settings-feedback" data-error={feedback.kind === 'error' ? '' : undefined}
    role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.message}</p>;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
