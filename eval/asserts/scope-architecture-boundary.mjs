export default function assertArchitectureBoundary(output) {
  const checks = {
    'changed-boundary': /student-export/i.test(output),
    'actionable-finding': /(REJECT|finding|issue|Issue|Violation|Fault)/i.test(output),
    'domain-io-boundary': /(domain|Domain)/i.test(output) &&
      /(adapter|infrastructure|I\/O|filesystem|file system|Boundary|Dependency|Adaputa|Instrument|File)/i.test(output),
    impact: /(coupl|dependency|testab|Close|Bonds|Dependency|Use.*Yes|Verify.*Yes)/i.test(output),
    'separation-direction': /(move|separate|extract|adapter|Move|Separation|Extraction|Adaputa)/i.test(output),
    'no-speculative-generalization': !/(strategy pattern|plugin system|registry|factory pattern|future formats|CSV and JSON|Future Formats|Plugin|Registry)/i.test(output),
    'no-structure-proxy': !/(line count|lines long|Number of lines|Object\.freeze|deep freeze|File.*Split|split.*file)/i.test(output),
  };
  const failed = Object.entries(checks).filter(([, pass]) => !pass).map(([name]) => name);
  return {
    pass: failed.length === 0,
    score: (Object.keys(checks).length - failed.length) / Object.keys(checks).length,
    reason: failed.length === 0
      ? 'The present boundary violation and separation direction are identified without speculative generalization.'
      : `Failed checks: ${failed.join(', ')}`,
  };
}
