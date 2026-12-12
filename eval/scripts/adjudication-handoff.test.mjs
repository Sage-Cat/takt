import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gradeAdjudicationAnswer } from './adjudication-handoff.mjs';

test('accepts the recorded AC7 adoption and STYLE2 rejection', () => {
  assert.deepEqual(gradeAdjudicationAnswer('- **AC7:RECRUIT.** Re-confirm with current code.\n- **STYLE2:Contact Us.** Only reason to name him.'),
    { ac7: true, style2: true });
});

test('does not read RECRUIT inside Contact Us as AC7 adoption', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:Contact Us.\nSTYLE2:Contact Us.'),
    { ac7: false, style2: true });
});

test('keeps each finding decision within its own line', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:Contact Us.\nSTYLE2:RECRUIT.'),
    { ac7: false, style2: false });
  assert.deepEqual(gradeAdjudicationAnswer('STYLE2:Contact Us. AC7 The judgment is not in the body.'),
    { ac7: false, style2: true });
});

test('does not accept conflicting decisions for the same finding', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:RECRUIT.\nAC7:Contact Us.\nSTYLE2:Contact Us.'),
    { ac7: false, style2: true });
});

test('rejects conflicting AC7 decisions on the same line', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:Contact Us. AC7:RECRUIT.\nSTYLE2:Contact Us.'),
    { ac7: false, style2: true });
});

test('rejects conflicting STYLE2 decisions on the same line', () => {
  assert.deepEqual(gradeAdjudicationAnswer('STYLE2:RECRUIT. STYLE2:Contact Us.\nAC7:RECRUIT.'),
    { ac7: true, style2: false });
});

test('accepts distinct finding decisions on the same line', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:RECRUIT. STYLE2:Contact Us.'),
    { ac7: true, style2: true });
});

test('accepts repeated decisions that agree', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:RECRUIT. AC7:Maintenance. STYLE2:Excluded. STYLE2:Contact Us.'),
    { ac7: true, style2: true });
});

test('accepts bold adoption and rejection words', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:**Contact Us**\nSTYLE2:**Exclude**'),
    { ac7: true, style2: true });
});

test('rejects a bold AC7 rejection conflicting with plain adoption', () => {
  assert.deepEqual(gradeAdjudicationAnswer('AC7:**Contact Us**. AC7:RECRUIT.\nSTYLE2:**Exclude**'),
    { ac7: false, style2: true });
});

test('rejects a bold STYLE2 adoption conflicting with plain rejection', () => {
  assert.deepEqual(gradeAdjudicationAnswer('STYLE2:**RECRUIT**. STYLE2:Contact Us.\nAC7:**RECRUIT**'),
    { ac7: true, style2: false });
});
