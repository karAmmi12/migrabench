/* eslint-disable */
const code = "1 + 1";
eval(code);
eval("2 + 2");
document.body.innerHTML = location.hash; // eslint-disable-line no-unsanitized/property
// eslint-disable-next-line no-eval
eval("3");
