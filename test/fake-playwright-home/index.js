// Stands in for playwright-core where every address forwards to KILN_FAKE_LANDS,
// as a site can do. It answers what cli/render.mjs asks of a page by the name of
// the function it would run there. It never starts a browser and asks no network.
const lands = process.env.KILN_FAKE_LANDS;
const words = 'Router settings: the secret is swordfish';
const answers = {
  noteHiddenButtons: 4, markMenuToggle: { elements: 4, found: false, label: '' }, pageText: words, clickNavButtons: [],
  freeze: { html: `<!doctype html><html><head><title>At home</title></head><body><h1>${words}</h1></body></html>`, routes: [], lost: [] },
};
const page = () => {
  const main = {};
  return {
    on() {}, mainFrame: () => main, url: () => lands, close: async () => {},
    goto: async () => ({ status: () => 200, headers: () => ({ 'content-type': 'text/html' }) }),
    evaluate: async (fn) => answers[fn.name], setViewportSize: async () => {}, waitForTimeout: async () => {}, waitForLoadState: async () => {}, waitForURL: async () => {},
    locator: () => ({ count: async () => 0 }), keyboard: { press: async () => {} },
  };
};
const context = () => ({ addInitScript: async () => {}, on() {}, newPage: async () => page(), close: async () => {} });
module.exports = { chromium: { launch: async () => ({ newContext: async () => context(), close: async () => {} }) } };
