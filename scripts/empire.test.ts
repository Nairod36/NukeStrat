import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game/game';
import { NUKES, Terrain, TPS, batteryRange, batteryReload } from '../src/game/constants';
import { CRUISER, updateNavy } from '../src/game/navy';
import { execute, fingerprint, validCommand } from '../src/net/protocol';

function game(pid = 1) {
  const g = new Game({ width: 320, height: 200, seed: 42, bots: 0, playerName: 'A', difficulty: 'normal',
    seats: [{name:'A',color:1},{name:'B',color:2},{name:'C',color:3}], mapType:'archipelago' },pid);
  g.startPlay();
  for (const p of g.alivePlayers) p.metal = p.credits = 10000;
  return g;
}

function advance(g: Game, n: number) {
  for (let i=0; i<n; i++) g.update();
}

test('la perte de la dernière ville réduit proportionnellement réserve, flotte et front', () => {
  const g = game(), p = g.human;
  for (let i=0; i<g.N && p.tiles<6000; i++) if (g.isLand(i) && !g.owner[i]) g.setOwner(i, 1);
  assert.ok(g.build(1, 'city', p.spawnTile).ok);
  advance(g,10*TPS);
  assert.equal(p.maxTroops,5500);
  p.troops = p.maxTroops;
  assert.ok(g.attack(1,0,0.5).ok);
  p.troops -= 1100;
  g.boats.push({ id: 501, owner:1, troops:1100, path:[1,2], pos:0, target:3, hitTick:-1 });
  g.setOwner(p.spawnTile,2);
  assert.equal(g.builtCount(1,'city'),0);
  assert.equal(p.maxTroops,3000);
  assert.equal(Math.round(g.totalTroops(1)),3000);
  assert.equal(g.boats[0].troops,600);
  assert.equal(g.attacks[0].troops,1500);
  assert.ok(g.retreat(1,g.attacks[0].id).ok);
  assert.equal(Math.round(g.totalTroops(1)),3000);
  assert.equal(g.player(2)?.citySlots,2500);
});

test('enclave fermée, ouverture, allié et bord de carte', () => {
  const g = game();
  const i = 70 * g.w + 56;
  for (const t of [i,i+1,i+2,i-1,i+g.w,i-g.w,i+1+g.w,i+1-g.w]) {
    g.map.terrain[t] = Terrain.Plains;
    g.setOwner(t, t===i || t===i+1 ? 2 : 1);
  }
  g.setOwner(0,2);
  g.secondUpdate();
  assert.equal(g.enclaves.owner[i],2);
  assert.equal(g.enclaves.owner[0],0);
  const cost = g.conquestCost(1,2,i);
  g.setOwner(i+2,0);
  g.secondUpdate();
  assert.equal(g.enclaves.owner[i],0);
  assert.equal(g.conquestCost(1,2,i)*0.45,cost);
  g.setOwner(i+2,3);
  g.secondUpdate();
  assert.equal(g.enclaves.owner[i],2);
  assert.ok(g.requestAlliance(2,3).ok);
  assert.ok(g.respondAlliance(3,2,true).ok);
  g.secondUpdate();
  assert.equal(g.enclaves.owner[i],0);
});

function onCoast(g:Game, type:'port'|'battery') {
  const t = g.map.coast.findIndex((kind,i)=>kind===1 && !g.owner[i] && !g.relays.includes(i) && g.dockOf(i)>=0);
  g.setOwner(t,1);
  assert.ok(g.build(1,type,t).ok);
  advance(g,20*TPS);
  return g.structures[0];
}

test('deux clients commandent un croiseur, le redirigent en mer puis le réparent', () => {
  const games = [game(),game(2)];
  for (const g of games) {
    const {id,dock} = onCoast(g,'port');
    const order = { kind:'cruiser', id } as const;
    assert.ok(validCommand(order,g));
    assert.ok(!execute(g,2,order).ok);
    const before = g.player(1)!.credits;
    assert.ok(execute(g,1,order).ok);
    assert.ok(!execute(g,1,order).ok);
    assert.equal(before - g.player(1)!.credits,CRUISER.credits);
    const c = g.cruisers[0];
    const tile = g.seaId.findIndex((s,i)=>s===g.seaId[dock] && Math.abs(i-dock)>5000);
    assert.ok(tile>=0);
    assert.ok(!g.sail(1,c.id,g.player(1)!.spawnTile).ok);
    assert.ok(!g.sail(2,c.id,tile).ok);
    assert.ok(execute(g,1,{kind:'sail',id:c.id,tile}).ok);
    assert.ok(c.path.every(i=>!g.isLand(i)));
    advance(g,7);
    const pos = g.boatPos(c);
    assert.ok(g.sail(1,c.id,dock).ok);
    assert.deepEqual(g.boatPos(c),pos);
    c.hp--;
    advance(g,9*TPS);
    assert.equal(c.hp,CRUISER.hp);
    assert.equal(c.pos,c.path.length-1);
  }
  assert.equal(fingerprint(games[0]),fingerprint(games[1]));
  games[1].cruisers[0].hp--;
  assert.notEqual(fingerprint(games[0]),fingerprint(games[1]));
});

test('la défense côtière privilégie une invasion, épargne les alliés et évolue par niveau', () => {
  const g = game(), s = onCoast(g,'battery');
  const sea = g.dockOf(s.tile);
  const fleet = (owner:number,target:number) => ({id:owner,owner,target,path:[sea,sea],pos:0,hitTick:-1,troops:500});
  const invading = fleet(2,s.tile), other = fleet(3,g.player(3)!.spawnTile);
  g.boats.push(other,invading);
  updateNavy(g);
  assert.equal(other.troops,500);
  assert.ok(invading.troops < 300);
  assert.equal(s.cooldown,batteryReload(1));
  assert.ok(batteryRange(3)>batteryRange(1));
  assert.ok(batteryReload(3)<batteryReload(1));
  assert.ok(g.requestAlliance(1,2).ok && g.respondAlliance(2,1,true).ok);
  const now=invading.troops;
  s.cooldown=0;
  updateNavy(g);
  assert.equal(invading.troops,now);
  assert.ok(other.troops<500);
  const lost=g.boats.length;
  for(let i=0;i<5;i++){ s.cooldown=0;updateNavy(g); }
  assert.equal(g.boats.length,lost-1);
});

test('les deux projectiles de jeu arrivent au tour prévu', () => {
  for (const type of ['tactical','strategic'] as const) {
    const g=game();
    const dist=108;
    g.missiles.push({ id:901, type, owner:1, sx:2, sy:3, tx:2+dist, ty:3, dist, traveled:0 });
    const ticks=Math.ceil(dist*TPS/NUKES[type].speed);
    assert.ok(ticks<dist*TPS/(type==='tactical'?30:22));
    advance(g,ticks-1);
    assert.equal(g.missiles.length,1);
    g.update();
    assert.equal(g.missiles.length,0);
  }
});

test('un croiseur protège le port contre plusieurs transports et disparaît dans la zone d’impact', () => {
  const g = game();
  const port = onCoast(g, 'port');
  assert.ok(g.commission(1, port.id).ok);
  const dock = port.dock;
  for (const owner of [2,3]) {
    g.boats.push({ id: 700+owner, owner, troops: 100, target: port.tile, path: [dock,dock], pos:0,hitTick:-1 });
  }
  updateNavy(g);
  assert.equal(g.boats.length,1);
  updateNavy(g);
  assert.equal(g.boats.length,1);
  for (let i=0;i<2*TPS;i++) updateNavy(g);
  assert.equal(g.boats.length,0);
  const x = dock % g.w, y = Math.floor(dock/g.w);
  g.missiles.push({ id: 802, type: 'tactical', owner: 2, sx:x, sy:y, tx:x, ty:y, dist:0, traveled:0 });
  g.update();
  assert.equal(g.cruisers.length,0);
});
