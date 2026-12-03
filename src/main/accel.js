'use strict';
// VTS のキー名 → Electron accelerator
function toAccelerator(keys) {
  const mods = [], main = [];
  for (const k of keys) {
    if (/^(Left|Right)?(Control|Ctrl)$/i.test(k)) mods.push('Control');
    else if (/^(Left|Right)?Shift$/i.test(k)) mods.push('Shift');
    else if (/^(Left|Right)?Alt$/i.test(k) || /^AltGr$/i.test(k)) mods.push('Alt');
    else if (/^(Left|Right)?(Command|Windows|Super)$/i.test(k)) mods.push('Super');
    else if (/^N(\d)$/.test(k)) main.push(k.slice(1));
    else if (/^Alpha(\d)$/.test(k)) main.push(k.slice(5));
    else if (/^(Keypad|Num|Numpad)(\d)$/i.test(k)) main.push('num' + k.match(/\d/)[0]);
    else if (/^F\d{1,2}$/i.test(k) || /^[A-Z]$/i.test(k)) main.push(k.toUpperCase());
    else if (/^(Space|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Escape|Enter)$/i.test(k)) main.push(k);
    else return null;
  }
  if (main.length !== 1) return null;
  return [...new Set(mods), main[0]].join('+');
}


module.exports = { toAccelerator };
