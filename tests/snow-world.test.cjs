const test = require('node:test');
const assert = require('node:assert/strict');
const { SnowWorld, LEVELS, radiusFor, CEILING, CEILING_HOLD } = require('../public/app.js');

function advance(world, steps) {
  for (let i = 0; i < steps; i++) world.step(1 / 120);
}

test('five levels have increasing sizes and branch counts', () => {
  assert.deepEqual(LEVELS.map(level => level.branches), [4, 6, 8, 10, 12]);
  for (let i = 1; i < LEVELS.length; i++) assert.ok(LEVELS[i].radius > LEVELS[i - 1].radius);
});

test('a drop lands and merges with an equal piece, awarding points', () => {
  const world = new SnowWorld(700, 450);
  assert.equal(world.drop(1, 168), true);
  assert.equal(world.drop(1, 300), false);
  advance(world, 200);
  assert.ok(world.merges >= 1);
  assert.ok(world.score >= 10);
  assert.equal(world.activeId, null);
});

test('different levels roll on contact without merging', () => {
  const world = new SnowWorld(700, 450);
  const bottom = world.makeBody(2, 350, 450 - 12 - radiusFor(2, 700));
  const top = world.makeBody(1, 350, bottom.y - bottom.r - radiusFor(1, 700) - 1);
  world.bodies = [bottom, top];
  advance(world, 150);
  assert.equal(world.merges, 0);
  assert.ok(Math.abs(top.x - 350) > 3);
});

test('merges can trigger a chain reaction', () => {
  const world = new SnowWorld(700, 450);
  const floor = 450 - 12;
  world.bodies = [
    world.makeBody(1, 300, floor - 18),
    world.makeBody(1, 336, floor - 18),
    world.makeBody(2, 358, floor - 26)
  ];
  advance(world, 2);
  assert.equal(world.merges, 2);
  assert.equal(world.score, 40);
  assert.equal(world.highest, 3);
});

test('resizing keeps every piece inside the field', () => {
  const world = new SnowWorld(700, 450);
  world.drop(4, 690);
  advance(world, 30);
  world.resize(390, 380);
  advance(world, 100);
  for (const body of world.bodies) {
    assert.ok(body.x >= body.r - .01 && body.x <= 390 - body.r + .01);
    assert.ok(body.y + body.r <= 380 - 12 + .01);
  }
});

test('the fifth level stays on the field until the ceiling is reached', () => {
  const world = new SnowWorld(700, 450);
  const r = radiusFor(4, 700);
  world.bodies = [world.makeBody(4, 350, 450 - 12 - r), world.makeBody(4, 350, 450 - 12 - 3 * r + .1)];
  advance(world, 2);
  assert.equal(world.state, 'playing');
  assert.equal(world.highest, 5);
  assert.ok(world.bodies.some(body => body.level === 5));
  assert.equal(world.events.some(event => event.type === 'ceiling'), false);
  assert.equal(world.drop(1, 100), true);
  world.reset();
  assert.equal(world.state, 'playing');
  assert.equal(world.score, 0);
  assert.equal(world.merges, 0);
});

test('only a sustained landed contact with the ceiling starts the finale', () => {
  const world = new SnowWorld(700, 450);
  assert.equal(world.drop(5, 100), false);
  const top = world.makeBody(1, 100, CEILING + radiusFor(1, 700) - 1);
  world.bodies = [top];
  world.checkCeiling(CEILING_HOLD);
  assert.equal(world.state, 'playing');
  top.landed = true;
  world.checkCeiling(CEILING_HOLD / 2);
  top.y += 10;
  world.checkCeiling(1);
  assert.equal(world.ceilingTime, 0);
  top.y -= 10;
  world.checkCeiling(CEILING_HOLD);
  assert.equal(world.state, 'won');
  assert.equal(world.events.filter(event => event.type === 'ceiling').length, 1);
  assert.equal(world.drop(1, 100), false);
});
