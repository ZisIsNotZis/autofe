// JSON is data, not a JavaScript object literal: __proto__ is an ordinary key.
// Escape the enclosing script boundary after quoting the complete JSON text.
export function inlineJSON(value){return 'JSON.parse('+JSON.stringify(JSON.stringify(value)).replace(/</g,'\\u003c')+')';}
