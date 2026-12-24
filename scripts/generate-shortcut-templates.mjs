import { writeFile } from 'node:fs/promises';
import { Shortcut, actions, property, ref, repeatItem, shortcutInput, text, variable } from 'shortcutkit';

const API = '__BANGER_API_URL__';
const INSTALL_TOKEN = '__BANGER_INSTALL_TOKEN__';
const PLAYLIST = '__BANGER_PLAYLIST_NAME__';

function newBangerShortcut(name) {
  return new Shortcut(name, {
    color: 'Red',
    types: ['ActionExtension', 'NCWidget'],
    inputClasses: ['WFStringContentItem', 'WFImageContentItem', 'WFURLContentItem'],
  });
}

function triggerMessageContent() {
  return {
    WFSerializationType: 'WFTextTokenAttachment',
    Value: {
      Type: 'TriggerOutput',
      TriggerIdentifier: 'WFMessageTrigger',
      Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: 'Content' }],
    },
  };
}

function addAutomaticMessageCapture(s, messageValue) {
  const musicLinks = s.action(actions.text_match, {
    text: text(messageValue),
    WFMatchTextPattern: '(^|[^A-Za-z0-9/-])(?:https?://)((?:[A-Za-z0-9-]+\\.)*music\\.apple\\.com|(?:[A-Za-z0-9-]+\\.)*itunes\\.apple\\.com|open\\.spotify\\.com|spotify\\.com|spotify\\.link)/\\S*|(^|[^A-Za-z0-9./-])((?:[A-Za-z0-9-]+\\.)*music\\.apple\\.com|(?:[A-Za-z0-9-]+\\.)*itunes\\.apple\\.com|open\\.spotify\\.com|spotify\\.com|spotify\\.link)/\\S*',
    WFMatchTextCaseSensitive: false,
    ShowWhenRun: false,
  });
  const linkBranch = s.if(ref(musicLinks), 'has_any_value');
  const messageText = s.action(actions.gettext, { WFTextActionText: text(messageValue) });
  s.action(actions.setvariable, { WFInput: ref(messageText), WFVariableName: 'Banger Text' });
  s.otherwise(linkBranch);
  s.action(actions.exit, {});
  s.endIf(linkBranch);
}

function addInputCapture(s) {
  const triggerContent = triggerMessageContent();
  const triggerBranch = s.if(triggerContent, 'has_any_value');
  addAutomaticMessageCapture(s, triggerContent);

  s.otherwise(triggerBranch);
  const input = shortcutInput();
  const messageBody = property(input, 'body');
  const bodyBranch = s.if(messageBody, 'has_any_value');
  addAutomaticMessageCapture(s, messageBody);

  s.otherwise(bodyBranch);
  const messageContent = property(input, 'Content');
  const contentBranch = s.if(messageContent, 'has_any_value');
  addAutomaticMessageCapture(s, messageContent);

  s.otherwise(contentBranch);
  const images = s.action(actions.detect_images, { WFInput: input });
  const imageBranch = s.if(ref(images), 'has_any_value');
  const ocr = s.action(actions.extracttextfromimage, { imageFile: ref(images), contentType: 'allText' });
  const imageSharedText = s.action(actions.detect_text, { WFInput: input });
  const imageCombined = s.action(actions.gettext, {
    WFTextActionText: text(ref(imageSharedText), '\n', ref(ocr)),
  });
  s.action(actions.setvariable, { WFInput: ref(imageCombined), WFVariableName: 'Banger Text' });
  s.otherwise(imageBranch);
  const sharedText = s.action(actions.detect_text, { WFInput: input });
  const plainText = s.action(actions.gettext, { WFTextActionText: text(ref(sharedText)) });
  s.action(actions.setvariable, { WFInput: ref(plainText), WFVariableName: 'Banger Text' });
  s.endIf(imageBranch);
  s.endIf(contentBranch);
  s.endIf(bodyBranch);
  s.endIf(triggerBranch);

  return { input, combined: variable('Banger Text') };
}

function addSetupHandoff(s) {
  const setupMatch = s.action(actions.text_match, {
    text: text(variable('Banger Text')),
    WFMatchTextPattern: '^banger-setup:[A-Za-z0-9_-]{20,128}$',
    WFMatchTextCaseSensitive: true,
    ShowWhenRun: false,
  });
  const setupBranch = s.if(ref(setupMatch), 'has_any_value');
  const tokenText = s.action(actions.text_replace, {
    WFInput: variable('Banger Text'),
    WFReplaceTextFind: 'banger-setup:',
    WFReplaceTextReplace: '',
    WFReplaceTextCaseSensitive: true,
    WFReplaceTextRegularExpression: false,
  });
  s.action(actions.setstoredcontent, {
    WFInput: ref(tokenText),
    WFStoredContentKey: 'Banger Install Token',
    WFStoredContentGlobalValue: false,
  });
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: 'Setup finished. Turn on Banger’s Automation switch, then run the test song.',
  });
  s.action(actions.output, {
    WFOutput: text('banger-setup-ok'),
    WFNoOutputSurfaceBehavior: 'Do Nothing',
  });
  s.endIf(setupBranch);
}

function addResultNotification(s, response, fallback) {
  const summary = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'summary',
  });
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: text(ref(summary), fallback),
  });
}

function xmlEscapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function importQuestionXml(question) {
  return `\t<dict>\n\t\t<key>ActionIndex</key>\n\t\t<integer>${question.actionIndex}</integer>\n\t\t<key>Category</key>\n\t\t<string>Parameter</string>\n\t\t<key>DefaultValue</key>\n\t\t<string>${xmlEscapeText(question.defaultValue)}</string>\n\t\t<key>ParameterKey</key>\n\t\t<string>${xmlEscapeText(question.parameterKey)}</string>\n\t\t<key>Text</key>\n\t\t<string>${xmlEscapeText(question.text)}</string>\n\t</dict>`;
}

function withImportQuestions(xml, questions) {
  if (!questions.length) return xml;
  const body = questions.map(importQuestionXml).join('\n');
  const block = `\t<key>WFWorkflowImportQuestions</key>\n\t<array>\n${body}\n\t</array>\n`;
  return xml.replace('\t<key>WFWorkflowImportQuestions</key>\n\t<array/>\n', block);
}

function withClipboardFallback(xml) {
  const behavior = '\t<key>WFWorkflowNoInputBehavior</key>\n\t<dict>\n\t\t<key>Name</key>\n\t\t<string>WFWorkflowNoInputBehaviorGetClipboard</string>\n\t\t<key>Parameters</key>\n\t\t<dict/>\n\t</dict>\n';
  return xml.replace('\t<key>WFWorkflowActions</key>\n', behavior + '\t<key>WFWorkflowActions</key>\n');
}

function messageTriggerXml(value, uuid) {
  return `\t\t<dict>
\t\t\t<key>WFTriggerIdentifier</key>
\t\t\t<string>WFMessageTrigger</string>
\t\t\t<key>WFTriggerSerializedParameters</key>
\t\t\t<dict>
\t\t\t\t<key>WFMessageContains</key>
\t\t\t\t<string>${xmlEscapeText(value)}</string>
\t\t\t\t<key>WFMessageConditions</key>
\t\t\t\t<dict>
\t\t\t\t\t<key>Value</key>
\t\t\t\t\t<dict>
\t\t\t\t\t\t<key>WFActionParameterFilterPrefix</key>
\t\t\t\t\t\t<integer>1</integer>
\t\t\t\t\t\t<key>WFContentPredicateBoundedDate</key>
\t\t\t\t\t\t<false/>
\t\t\t\t\t\t<key>WFActionParameterFilterTemplates</key>
\t\t\t\t\t\t<array>
\t\t\t\t\t\t\t<dict>
\t\t\t\t\t\t\t\t<key>Property</key>
\t\t\t\t\t\t\t\t<string>Message</string>
\t\t\t\t\t\t\t\t<key>Operator</key>
\t\t\t\t\t\t\t\t<integer>1</integer>
\t\t\t\t\t\t\t\t<key>Removable</key>
\t\t\t\t\t\t\t\t<false/>
\t\t\t\t\t\t\t\t<key>Values</key>
\t\t\t\t\t\t\t\t<dict>
\t\t\t\t\t\t\t\t\t<key>Text</key>
\t\t\t\t\t\t\t\t\t<string>${xmlEscapeText(value)}</string>
\t\t\t\t\t\t\t\t</dict>
\t\t\t\t\t\t\t</dict>
\t\t\t\t\t\t</array>
\t\t\t\t\t</dict>
\t\t\t\t\t<key>WFSerializationType</key>
\t\t\t\t\t<string>WFContentPredicateTableTemplate</string>
\t\t\t\t</dict>
\t\t\t</dict>
\t\t\t<key>WFTriggerUUID</key>
\t\t\t<string>${uuid}</string>
\t\t</dict>`;
}

const MESSAGE_LINK_TRIGGERS = [
  ['music.apple.com', '2114C6B1-0A28-4291-AC2E-02C517EA0471'],
  ['itunes.apple.com', '8D009094-ACE3-48DE-9F61-0FF8F203B00A'],
  ['spotify.com', '1D9C03C0-E52B-4D6F-B230-CB93168ADDEF'],
  ['spotify.link', '58E2363B-831A-442D-A078-4BE8C6774D27'],
];

function withMessageAutomation(xml) {
  const entries = MESSAGE_LINK_TRIGGERS.map(([value, uuid]) => messageTriggerXml(value, uuid)).join('\n');
  const block = `\t<key>WFWorkflowTriggers</key>\n\t<array>\n${entries}\n\t</array>\n`;
  return xml.replace('\t<key>WFWorkflowActions</key>\n', block + '\t<key>WFWorkflowActions</key>\n');
}

function withModernClientVersion(xml) {
  return xml
    .replace('<key>WFWorkflowClientVersion</key>\n\t<string>4018.0.4</string>', '<key>WFWorkflowClientVersion</key>\n\t<string>5037.111</string>')
    .replace('<key>WFWorkflowMinimumClientVersion</key>\n\t<integer>900</integer>', '<key>WFWorkflowMinimumClientVersion</key>\n\t<integer>5023</integer>')
    .replace('<key>WFWorkflowMinimumClientVersionString</key>\n\t<string>900</string>', '<key>WFWorkflowMinimumClientVersionString</key>\n\t<string>5023</string>')
    ;
}

function finishShortcutXml(xml) {
  return withMessageAutomation(withModernClientVersion(withClipboardFallback(deterministicIds(xml))));
}

function deterministicIds(xml) {
  const ids = new Map();
  return xml.replace(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g, (id) => {
    if (!ids.has(id)) ids.set(id, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
    return ids.get(id);
  });
}

function buildSpotify() {
  const s = newBangerShortcut('Banger');
  const { combined } = addInputCapture(s);
  addSetupHandoff(s);
  const token = s.action(actions.getstoredcontent, {
    WFStoredContentKey: 'Banger Install Token',
    WFStoredContentGlobalValue: false,
  });
  const tokenBranch = s.if(ref(token), 'has_no_value');
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: 'Spotify setup is missing. Open the Banger setup page and tap Finish setup.',
  });
  s.action(actions.output, {
    WFOutput: text('banger-result:0:0'),
    WFNoOutputSurfaceBehavior: 'Do Nothing',
  });
  s.endIf(tokenBranch);
  const response = s.action(actions.downloadurl, {
    WFURL: `${API}/api/add`,
    WFHTTPMethod: 'POST',
    WFHTTPBodyType: 'JSON',
    WFJSONValues: { text: combined, source: 'shortcut', target: 'spotify' },
    WFHTTPHeaders: { Authorization: text('Bearer ', ref(token)) },
  });
  addResultNotification(s, response, '');
  const addedCount = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'added',
  });
  const duplicateCount = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'duplicates',
  });
  s.action(actions.output, {
    WFOutput: text('banger-result:', ref(addedCount), ':', ref(duplicateCount)),
    WFNoOutputSurfaceBehavior: 'Do Nothing',
  });
  return finishShortcutXml(s.toXml());
}

function buildApple() {
  const s = newBangerShortcut('Banger');
  const playlist = s.action(actions.gettext, { WFTextActionText: PLAYLIST });
  const { combined } = addInputCapture(s);
  addSetupHandoff(s);
  const response = s.action(actions.downloadurl, {
    WFURL: `${API}/api/extract`,
    WFHTTPMethod: 'POST',
    WFHTTPBodyType: 'JSON',
    WFJSONValues: { text: combined, source: 'shortcut', target: 'apple' },
  });
  const songCount = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'count',
  });
  const songCountText = s.action(actions.gettext, { WFTextActionText: text(ref(songCount)) });
  const noSongsBranch = s.if(ref(songCountText), 'is', '0');
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: 'No Apple Music match was found in that message.',
  });
  s.action(actions.output, {
    WFOutput: text('banger-result:0:0'),
    WFNoOutputSurfaceBehavior: 'Do Nothing',
  });
  s.endIf(noSongsBranch);
  const queryText = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'appleQueriesText',
  });
  const lines = s.action(actions.text_split, {
    text: ref(queryText),
    WFTextSeparator: 'New Lines',
  });
  const beforePlaylist = s.action(actions.get_playlist, {
    WFPlaylistName: text(ref(playlist)),
  });
  const beforeCount = s.action(actions.count, {
    Input: ref(beforePlaylist),
    WFCountType: 'Items',
  });
  const group = s.repeatEach(ref(lines));
  const results = s.action(actions.searchitunes, {
    WFSearchTerm: repeatItem(),
    WFMediaType: 'Music',
    WFAttribute: 'All',
    WFEntity: 'Songs',
    WFItemLimit: 1,
  });
  const first = s.action(actions.getitemfromlist, {
    WFInput: ref(results),
    WFItemSpecifier: 'First Item',
  });
  s.action(actions.addtoplaylist, {
    WFInput: ref(first),
    WFPlaylistName: text(ref(playlist)),
  });
  s.endRepeatEach(group);
  const afterPlaylist = s.action(actions.get_playlist, {
    WFPlaylistName: text(ref(playlist)),
  });
  const afterCount = s.action(actions.count, {
    Input: ref(afterPlaylist),
    WFCountType: 'Items',
  });
  const addedCount = s.action(actions.math, {
    WFInput: ref(afterCount),
    WFMathOperation: '-',
    WFMathOperand: ref(beforeCount),
  });
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: text('Banger finished. Confirmed playlist additions: ', ref(addedCount), '.'),
  });
  s.action(actions.output, {
    WFOutput: text('banger-result:', ref(addedCount), ':0'),
    WFNoOutputSurfaceBehavior: 'Do Nothing',
  });
  return finishShortcutXml(s.toXml());
}

const output = `// Generated by scripts/generate-shortcut-templates.mjs. Do not edit by hand.\nexport const SHORTCUT_TEMPLATES = ${JSON.stringify({ spotify: buildSpotify(), apple: buildApple() }, null, 2)};\n`;
await writeFile(new URL('../src/shortcut-templates.mjs', import.meta.url), output);
console.log('Generated src/shortcut-templates.mjs');
