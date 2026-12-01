'use strict';

// Cluster Info's transmission fluid temperature (apps/cluster_info/gearbox.js) against a fake signals object:
// the BasicDataSet value (deg C + 48, 255 = none) counts once it has moved, and with visible() false (the
// setting Transmission temperature source on the car's signal) no diagnostic link is ever opened.
//   node kit/tools/test_cluster_info_trans.js

const assert = require('assert');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..'), KIT = path.join(ROOT, 'kit', 'runtime');
const load = Module._load;
Module._load = function (req, parent, isMain) {
    if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return load.call(this, req, parent, isMain);
};
const { Gearbox } = require(path.join(ROOT, 'apps', 'cluster_info', 'gearbox.js'));

let ok = 0;
const check = (name, fn) => { fn(); ok++; console.log('ok   ' + name); };
const log = { info() {}, warn(m) { throw new Error('unexpected warning: ' + m); } };

function fake() {
    const f = { handler: null, proxies: 0 };
    f.signals = {
        watch: (iface, inst, h) => { assert.strictEqual(iface, 'de.bmw.infrastructure.analytics.BasicDataSet'); f.handler = h.basicDataSet; return Promise.resolve({}); },
        proxy: () => { f.proxies++; return Promise.reject(new Error('no link in this test')); },
    };
    return f;
}

const f = fake();
const gb = new Gearbox({ signals: f.signals }, log, () => false).start();
check('nothing until the signal says something', () => assert.strictEqual(gb.temp(), null));
f.handler({ valueTemperatureTransmissionOil: 130 });
check('a value that has not moved yet is not trusted (some cars leave it at one number)', () => assert.strictEqual(gb.temp(), null));
f.handler({ valueTemperatureTransmissionOil: 255 });
check('255 is no value', () => assert.strictEqual(gb.temp(), null));
f.handler({ valueTemperatureTransmissionOil: 131 });
check('once it moves: raw - 48 = deg C, from the car signal', () => { assert.strictEqual(gb.temp(), 83); assert.strictEqual(gb.source(), 'signal'); });
check('signal only: no diagnostic link was opened', () => assert.strictEqual(f.proxies, 0));
check('the gearbox unit answering: its value first', () => {
    gb.link = {};                                   // (as if opened: the unit is being asked)
    gb.egs[0].val.put(79, Date.now());
    assert.strictEqual(gb.temp(), 79); assert.strictEqual(gb.source(), 'EGS');
});
gb.stop();

// Redline's rule: once the unit is asked and has no temperature, an unmoved signal counts too
const f2 = fake();
const gb2 = new Gearbox({ signals: f2.signals }, log, () => false).start();
f2.handler({ valueTemperatureTransmissionOil: 128 });
check('signal not moved, unit not asked: no value yet', () => assert.strictEqual(gb2.temp(), null));
gb2.link = {}; gb2.egs.forEach((e) => { e.gone = true; });
check('unit has neither identifier: the unmoved signal counts (80 deg C)', () => { assert.strictEqual(gb2.temp(), 80); assert.strictEqual(gb2.source(), 'signal'); });
gb2.egs.forEach((e) => { e.gone = false; }); gb2.silent = 3;
check('unit silent 3 times: the unmoved signal counts', () => assert.strictEqual(gb2.temp(), 80));
gb2.stop();

console.log(ok + ' checks passed');
