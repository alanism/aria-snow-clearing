// Run against an isolated room. See README for browser dependencies.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const url = process.env.PLOW_URL || 'http://127.0.0.1:5327/';
const tablet = process.argv.includes('--touch');
const useWebkit = process.argv.includes('--webkit');

async function run() {
  const browser = useWebkit ? await webkit.launch() : await chromium.launch({channel:'chromium', args:['--enable-gpu']});
  const errors = [];
  const pageFor = async name => {
    const page = await browser.newPage({hasTouch: tablet, isMobile: tablet,
      viewport: tablet ? {width:1024, height:768} : {width:1366, height:850}});
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0,200)); });
    page.setDefaultTimeout(15000);
    await page.addInitScript(n => localStorage.setItem('cozy_plow_callsign', n), name);
    return page;
  };
  try {
    const p = await pageFor('Pilot One');
    const shot = async name => {
      if (process.env.PLOW_SHOTS) await p.screenshot({path: path.join(process.env.PLOW_SHOTS, name + '.png')});
    };
    const press = (page, selector) => tablet ? page.tap(selector) : page.click(selector);
    await p.goto(url);
    await p.waitForFunction(() => mpState.clientId && renderer.info.render.frame > 8);
    assert.equal(await p.locator('[data-world]').count(), 3);
    assert.equal(await p.evaluate(() => PLANET_RADIUS), 18.5);
    await press(p, '[data-pilot="1"]');
    await press(p, '[data-world="2"]');
    await shot('select');
    if (tablet) await press(p, '#start-mission-btn');
    else {
      const selected = p.locator('[data-world="2"]');
      await selected.hover();
      const highlight = await selected.evaluate(el => getComputedStyle(el).backgroundColor);
      await p.mouse.move(5, 5);
      assert.equal(highlight, await selected.evaluate(el => getComputedStyle(el).backgroundColor));
      await p.keyboard.press('Enter');
    }
    await p.waitForFunction(() => matchState === 'PLAYING' && PLANET_RADIUS === 37);
    await p.waitForTimeout(700);
    await shot('double');
    assert.equal(await p.evaluate(() => racersList[1].abilityName), 'Foxfire Spiral');
    assert.ok(await p.locator('#throw-btn').isVisible());
    await p.keyboard.down('w');
    await p.waitForFunction(() => racersList[1].starUntil > performance.now());
    assert.ok(await p.evaluate(() => racersList[1].starUntil - performance.now() > 14000));
    await p.waitForFunction(() => racersList[1].speed > racersList[1].baseSpeed * 1.4);
    await p.keyboard.up('w');
    await shot('boost');
    const room = await p.evaluate(() => mpState.roomCode);
    const guest = await pageFor('Pilot Two');
    await guest.goto(url + '?invite=' + room);
    await guest.waitForFunction(() => mpState.players.length === 2 && PLANET_RADIUS === 37);
    await press(guest, '[data-pilot="0"]');
    await press(guest, '#start-mission-btn');
    await p.waitForFunction(() => racersList[0].isRemotePlayer);
    assert.equal(await guest.locator('#throw-btn').isVisible(), false);
    await p.evaluate(() => {
      const aria = racersList[1], alan = racersList[0];
      aria.normal.copy(alan.normal).addScaledVector(alan.forward, -0.1).normalize();
      aria.speed = 0;
    });
    if (tablet) await p.tap('#throw-btn');
    else await p.keyboard.press('f');
    await guest.waitForFunction(() => racersList[0].dizzyUntil > performance.now());
    const remaining = await guest.evaluate(() => racersList[0].dizzyUntil - performance.now());
    assert.ok(remaining <= 2000 && remaining > 1500);
    await guest.keyboard.down('w');
    await guest.waitForTimeout(350);
    assert.equal(await guest.evaluate(() => racersList[0].speed), 0);
    await shot('throw');
    assert.match(await p.evaluate(() => racersList[0].friendTagEl.textContent), /Dizzy/);
    await guest.waitForFunction(() => racersList[0].speed > 0);
    await guest.keyboard.up('w');
    await p.keyboard.press('c');
    await press(p, '[data-world="5"]');
    await press(p, '#start-mission-btn');
    for (const page of [p,guest]) {
      await page.waitForFunction(() => PLANET_RADIUS === 92.5 && matchState === 'PLAYING');
      await page.waitForTimeout(400);
      assert.ok(await page.evaluate(() => Math.abs(coreSphere.geometry.parameters.radius * coreSphere.scale.x - (PLANET_RADIUS - 0.34)) < 0.001 &&
        renderer.info.render.triangles < 1500000 && racersList[activeRacerIdx].starUntil === 0));
    }
    await shot('giant');
    await p.keyboard.press('c');
    await press(p, '[data-world="1"]');
    await press(p, '#start-mission-btn');
    await guest.waitForFunction(() => PLANET_RADIUS === 18.5);
    await guest.close();
    await p.waitForFunction(() => mpState.players.length === 1 && !racersList[0].isRemotePlayer);
    await p.evaluate(() => {
      const alan = racersList[0], aria = racersList[1];
      aria.snowballRadius = 4;
      alan.normal.copy(aria.normal).addScaledVector(aria.forward, 0.35).normalize();
      alan.nextLaserAt = performance.now();
    });
    await p.waitForFunction(() => laser.target === racersList[1]);
    const initial = await p.evaluate(() => [laser.until - performance.now(), racersList[0].nextLaserAt - performance.now()]);
    assert.ok(initial[0] > 2550 && initial[0] <= 3000 && initial[1] > 59500 && initial[1] <= 60000);
    await p.waitForTimeout(550);
    await shot('laser');
    await p.waitForFunction(() => !laser.target);
    assert.ok(await p.evaluate(() => racersList[1].snowballRadius <= 2.1 && racersList[0].nextLaserAt > performance.now()));
    await p.keyboard.press('F1');
    await p.evaluate(() => {racersList[0].nextLaserAt = 0;});
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => !!laser.target), false);
    assert.deepEqual(errors, []);
    console.log('World sizes, pickup, multiplayer throw, recovery, AI laser and human Alan passed.');
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
