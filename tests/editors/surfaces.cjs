// Only synthetic content. No forms, navigation to live sites, simulated paste or external scripts.
module.exports = {
  empty: "<textarea autofocus></textarea>",
  populated: "<textarea autofocus>Blue seven</textarea>",
  multiline: "<textarea autofocus>Blue seven\nकल 🙂</textarea>",
  single: '<input autofocus value="Example">',
  editable: "<div contenteditable autofocus></div>",
  draft: "<div contenteditable autofocus>Draft</div>",
  nested: "<div contenteditable autofocus><span><i>Draft</i></span></div>",
  rich: "<div contenteditable autofocus><p>First</p><p><b>Second</b></p></div>",
  message: '<div role="textbox" aria-multiline="true" contenteditable autofocus><p><br></p></div>',
  prompt: '<div role="textbox" class="ProseMirror" contenteditable autofocus><p>Question</p></div>',
  email: '<div role="textbox" contenteditable autofocus>Draft<br><i>Signature</i></div>',
  react: '<main></main><script src="react.js"></script>',
  iframe: '<iframe srcdoc="<textarea autofocus>Draft</textarea>"></iframe>',
  readonly: '<textarea readonly autofocus>Read only</textarea>',
  password: '<input type="password" autofocus>',
};
