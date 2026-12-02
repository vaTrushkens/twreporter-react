// Run only via Mocha --require, before importing ReactDOM or the UI modules.
// Reuse jsdom already installed by isomorphic-dompurify; no browser is downloaded.
const { JSDOM } = require('jsdom')
const dom = new JSDOM(
  '<!doctype html><html><head></head><body></body></html>',
  {
    url: 'http://localhost/search',
    pretendToBeVisual: true,
  }
)
const previous = new Map()
const values = {
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  IS_REACT_ACT_ENVIRONMENT: true,
}
Object.keys(values).forEach(key => {
  previous.set(key, Object.getOwnPropertyDescriptor(global, key))
  Object.defineProperty(global, key, {
    configurable: true,
    writable: true,
    value: values[key],
  })
})

module.exports = function restoreSearchTestDom() {
  dom.window.close()
  previous.forEach((descriptor, key) => {
    if (descriptor) Object.defineProperty(global, key, descriptor)
    else delete global[key]
  })
}
