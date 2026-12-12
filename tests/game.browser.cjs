// Run against a local build with Playwright Chromium available to Node.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const useWebKit = process.argv.includes('--webkit');
const touch = useWebKit || process.argv.includes('--touch');
const url = process.env.PLOW_URL || 'http://127.0.0.1:5317/';
const size = touch ? {width: 1024, height: 768} : {width: 1366, height: 850};

async function checkGame() {
  const browser = useWebKit ? await webkit.launch() : await chromium.launch({channel: 'chromium', args: ['--enable-gpu', '--disable-backgrounding-occluded-windows']});
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  try {
    const page = await browser.newPage({viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch && !useWebKit ? 2 : 1});
    page.setDefaultTimeout(useWebKit ? 25000 : 12000);
    page.on('pageerror', e => { failures.push(e.message); console.error(e.message); });
    page.on('console', m => {
      if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) failures.push(m.text().slice(0, 200));
    });
    const shot = async name => {
      if (process.env.PLOW_SHOTS) await page.screenshot({
        path: path.join(process.env.PLOW_SHOTS, (useWebKit ? 'webkit-' : touch ? 'tablet-' : 'desktop-') + name + '.png'), scale: 'css'
      });
    };
    await page.goto(url);
    assert.match(await page.title(), /Cozy Plow/);
    assert.equal(await page.locator('vite-error-overlay').count(), 0);
    await page.waitForFunction(() => renderer.info.render.frame > 7);
    const select = await page.evaluate(() => ({
      names: racersList.map(r => r.name), pixels: renderer.domElement.width * renderer.domElement.height,
      cells: snowHeightArray.length, triangles: renderer.info.render.triangles,
      goal: document.querySelector('#char-select-overlay').innerText.includes('90%'),
      startHeight: document.querySelector('#start-mission-btn').getBoundingClientRect().height
    }));
    console.log({select});
    assert.deepEqual(select.names, ['Alan', 'Aria', 'Charlotte', 'Olivia', 'Binh', 'Julianne']);
    assert.equal(select.cells, 135000);
    check(select.pixels <= 2100000, 'High-density drawing buffer exceeds 2.1M pixels');
    check(select.goal, 'No 90% stage goal in pilot selection');
    check(select.startHeight >= 44, 'Start target under 44px');
    check(select.triangles < 1000000, 'Preview exceeds 1M triangles');
    const card = page.locator('[data-pilot="1"]');
    if (touch) await card.tap();
    else await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => activeRacerIdx === 1);
    await page.waitForTimeout(350);
    await shot('select');
    const fit = await page.evaluate(() => {
      const top = document.querySelector('.select-top-stack').getBoundingClientRect().bottom;
      const bottom = document.querySelector('.select-bottom-panel').getBoundingClientRect().top;
      const point = new THREE.Vector3();
      let low = 0, high = innerHeight;
      racersList[activeRacerIdx].visualGroup.traverseVisible(mesh => {
        if (!mesh.isMesh || mesh.material.transparent) return;
        const pos = mesh.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(camera);
          const y = (1 - point.y) * innerHeight / 2;
          low = Math.max(low, y);
          high = Math.min(high, y);
        }
      });
      return {top, high, low, bottom};
    });
    console.log({fit});
    check(fit.high > fit.top && fit.low < fit.bottom && fit.low > fit.high, 'Pilot preview overlaps menu');
    if (touch) await page.locator('#start-mission-btn').tap();
    else await page.keyboard.press('Enter');
    await page.waitForFunction(() => matchState === 'PLAYING' && getComputedStyle(document.querySelector('#char-select-overlay')).visibility === 'hidden');
    const layout = await page.evaluate(() => {
      const box = id => document.getElementById(id).getBoundingClientRect();
      return { stick: box('joystick-zone').x, stickWidth: box('joystick-zone').width,
        smash: box('dash-attack-btn').x, ability: box('ability-btn').x,
        hits: ['dash-attack-btn','ability-btn','upg-rig','upg-speed'].map(id => box(id).height),
        right: box('hud-zone-top-right').x, goal: box('hud-zone-top-center').right,
        menu: box('mobile-hud-menu-btn').height
      };
    });
    console.log({layout});
    check(layout.menu >= 44 || layout.right >= layout.goal, 'Navigation overlaps progress');
    if (touch) {
      check(layout.stick < size.width / 3 && layout.stickWidth >= 100, 'No left-thumb steering area');
      check(layout.hits.every(h => h >= 44), 'Touch targets under 44px');
      check(layout.smash > size.width / 2 && layout.ability > size.width / 2, 'Actions outside right thumb zone');
      if (useWebKit) {
        await page.locator('#ability-btn').tap();
        check(await page.evaluate(() => racersList[1].abilityCooldown > 0), 'WebKit tap failed');
      } else {
        const input = await page.context().newCDPSession(page);
        const point = async (id, selector) => {
          const {x, y, width, height} = await page.locator(selector).boundingBox();
          return {id, x: x + width / 2, y: y + height / 2};
        };
        const send = (type, ...touchPoints) => input.send('Input.dispatchTouchEvent', {type, touchPoints});
        const steer = await point(1, '#joystick-zone');
        const action = await point(2, '#ability-btn');
        await send('touchStart', steer);
        steer.y -= 35;
        await send('touchMove', steer);
        await send('touchStart', steer, action);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        check(await page.evaluate(() => joystickInput.active && joystickInput.y < -0.3 &&
          racersList[1].speed > 0 && racersList[1].abilityCooldown > 0), 'Special failed during steering');
        await send('touchCancel');
        await page.waitForFunction(() => !joystickInput.active);
      }
    } else {
      await page.keyboard.down('w');
      await page.waitForFunction(() => racersList[1].speed > 0);
      await page.keyboard.press('e');
      await page.keyboard.up('w');
      check(await page.evaluate(() => racersList[1].abilityCooldown > 0), 'Keyboard special failed');
    }
    const metrics = await page.evaluate(async () => {
      const root = document.querySelector('#racer-rows-container');
      const first = root.querySelector('[data-racer-id="1"]');
      let swaps = 0;
      const watcher = new MutationObserver(changes => { swaps += changes.filter(c => c.addedNodes.length >= 6).length; });
      watcher.observe(root, {childList: true});
      const flakeVersion = snowflakeGeo.getAttribute('position').version;
      const times = [];
      let last = await new Promise(requestAnimationFrame);
      for (let i = 0; i < 20; i++) {
        const now = await new Promise(requestAnimationFrame);
        times.push(now - last);
        last = now;
      }
      watcher.disconnect();
      times.sort((a, b) => a - b);
      return {frames: times.length, medianMs: +times[10].toFixed(1), p95Ms: +times[18].toFixed(1),
        flakeUploads: snowflakeGeo.getAttribute('position').version - flakeVersion,
        triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, swaps,
        stable: !!first && first === root.querySelector('[data-racer-id="1"]'),
        progress: clearedTuftCount, zoom: camera.zoom};
    });
    console.log({metrics});
    const farSide = await page.evaluate(() => {
      const axis = camera.position.clone().normalize();
      return racersList.filter(r => r.normal.dot(axis) < -0.65 && r.visualSbScale < 1.1 &&
        r.knockbackState === 'NONE' && !r.isPlayer && !r.dashAttackTimer && !r.abilityActiveTimer)
        .filter(r => r.visualGroup.visible && r.group.visible).map(r => r.name);
    });
    check(!farSide.length, 'Drawing fully obscured pilots ' + farSide.join(', '));
    check(metrics.flakeUploads === 0, 'Falling snow vertex buffer re-uploaded each frame');
    check(metrics.triangles < 1500000, 'Gameplay exceeds 1.5M triangles');
    check(metrics.swaps === 0 && metrics.stable, 'Standings replaced while driving');
    check(metrics.progress > 0 && metrics.zoom === 1, 'Carving or play camera failed');
    await shot('play');
    if (touch) {
      await page.setViewportSize({width: 834, height: 1194});
      await page.waitForTimeout(450);
      await shot('portrait');
      check(await page.evaluate(() => ['joystick-zone','ability-btn','dash-attack-btn','upg-rig','upg-speed'].every(id => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
      })), 'Portrait controls obscured');
    }
    if (touch && layout.menu) {
      await page.locator('#mobile-hud-menu-btn').tap();
      const sheet = page.locator('#mobile-hud-sheet');
      await sheet.waitFor({state: 'visible'});
      await shot('menu');
      await sheet.locator('.racer-row[data-racer-id="2"]').tap();
      await page.waitForFunction(() => activeRacerIdx === 2);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    await page.waitForFunction(() => matchState === 'SELECT' &&
      getComputedStyle(document.querySelector('#char-select-overlay')).opacity === '1');
    const help = page.locator('#mobile-sheet-trigger-btn');
    check(await help.isVisible(), 'No help available');
    if (await help.isVisible()) {
      await help.click();
      await page.locator('#mobile-start-sheet').waitFor({state: 'visible'});
      await page.keyboard.press('Space');
      check(await page.evaluate(() => matchState === 'SELECT'), 'Help started a game');
      await page.keyboard.press('Escape');
      await page.locator('#start-open-mp-modal-btn').click();
      await page.locator('#mp-modal.visible').waitFor();
      assert.equal(await page.locator('#mp-modal .mp-pilot-choice').count(), 6);
      await page.keyboard.press('Escape');
    }
    await page.locator('[data-pilot="0"]').click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => activeRacerIdx === 1 && matchState !== 'SELECT'), 'Keyboard lost pilot after mouse selection');
    await page.keyboard.press('F6');
    await page.waitForFunction(() => activeRacerIdx === 5);
    await page.setViewportSize(touch ? {width: 844, height: 390} : {width: 1024, height: 488});
    await page.waitForTimeout(380);
    check(await page.evaluate(() => ['dash-attack-btn', 'ability-btn'].every(id => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      return el.clientWidth >= el.scrollWidth && r.bottom <= innerHeight;
    })), 'Action label overflow in short window');
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
}
checkGame().catch(error => { console.error(error); process.exitCode = 1; });
