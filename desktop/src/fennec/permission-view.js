(function (scope) {
  'use strict';
  function choices(options, targets, incomplete = false) {
    const unknown = incomplete || !Array.isArray(targets) || !targets.length;
    const order = unknown ? ['reject_once', 'reject_always', 'allow_once']
      : ['allow_once', 'allow_always', 'reject_once', 'reject_always'];
    const displayed = (Array.isArray(options) ? options : []).filter(o => order.includes(o.kind))
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    const primary = displayed.find(o => unknown ? /^reject/.test(o.kind) : o.kind === 'allow_once');
    return { options: displayed, primaryId: primary ? primary.optionId : null, unknown };
  }
  function label(option, options, translated) {
    return options.filter(o => o.kind === option.kind).length > 1 && option.name
      ? translated + ' (' + option.name + ')' : translated;
  }
  const api = { choices, label };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else scope.acaPermissionView = api;
})(typeof window === 'object' ? window : globalThis);
