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

function addAutomaticMessageCapture(s, messageValue) {
  const musicLinks = s.action(actions.text_match, {
    text: text(messageValue),
    WFMatchTextPattern: '((music\\.apple\\.com|itunes\\.apple\\.com|open\\.spotify\\.com|spotify\\.com|spotify\\.link)/\\S*|spotify:track:)',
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
  const input = shortcutInput();
  const messageBody = property(input, 'body');
  const bodyBranch = s.if(messageBody, 'has_any_value');
  addAutomaticMessageCapture(s, messageBody);

  s.otherwise(bodyBranch);
  const messageContent = property(input, 'content');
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

  return { input, combined: variable('Banger Text') };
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

function deterministicIds(xml) {
  const ids = new Map();
  return xml.replace(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g, (id) => {
    if (!ids.has(id)) ids.set(id, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
    return ids.get(id);
  });
}

function buildSpotify() {
  const s = newBangerShortcut('Banger');
  const token = s.action(actions.gettext, { WFTextActionText: INSTALL_TOKEN });
  const { combined } = addInputCapture(s);
  const response = s.action(actions.downloadurl, {
    WFURL: `${API}/api/add`,
    WFHTTPMethod: 'POST',
    WFHTTPBodyType: 'JSON',
    WFJSONValues: { text: combined, source: 'shortcut' },
    ShowHeaders: true,
    WFHTTPHeaders: { Authorization: text('Bearer ', ref(token)) },
  });
  addResultNotification(s, response, '');
  return withImportQuestions(withClipboardFallback(s.toXml()), [{
    actionIndex: 0,
    parameterKey: 'WFTextActionText',
    text: 'Paste your Banger setup key',
    defaultValue: INSTALL_TOKEN,
  }]);
}

function buildApple() {
  const s = newBangerShortcut('Banger');
  const playlist = s.action(actions.gettext, { WFTextActionText: PLAYLIST });
  const { combined } = addInputCapture(s);
  const response = s.action(actions.downloadurl, {
    WFURL: `${API}/api/extract`,
    WFHTTPMethod: 'POST',
    WFHTTPBodyType: 'JSON',
    WFJSONValues: { text: combined, source: 'shortcut' },
  });
  const queryText = s.action(actions.getvalueforkey, {
    WFInput: ref(response),
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'appleQueriesText',
  });
  const lines = s.action(actions.text_split, {
    text: ref(queryText),
    WFTextSeparator: 'New Lines',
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
  s.action(actions.notification, {
    WFNotificationActionTitle: 'Banger',
    WFNotificationActionBody: text('Finished adding matches to ', ref(playlist), '. Review the playlist for any low-confidence matches.'),
  });
  return withClipboardFallback(s.toXml());
}

const output = `// Generated by scripts/generate-shortcut-templates.mjs. Do not edit by hand.\nexport const SHORTCUT_TEMPLATES = ${JSON.stringify({ spotify: deterministicIds(buildSpotify()), apple: deterministicIds(buildApple()) }, null, 2)};\n`;
await writeFile(new URL('../src/shortcut-templates.mjs', import.meta.url), output);
console.log('Generated src/shortcut-templates.mjs');
