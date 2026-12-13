import { useState } from 'react';
import { useCtl, useUi } from './context';
import { HOLD_SECONDS } from '../../game/strategy';
import { lesson } from '../tutorial';

/** Le scénario observe les ordres habituels du joueur. Aucun changement de règle en réseau. */
export function Tutorial() {
  const ctl = useCtl();
  const spawn = useUi(s => s.spawn);
  const strategy = useUi(s => s.res.strategy);
  const managing = useUi(s => s.manage);
  const mode = useUi(s => s.mode);
  const [closed, close] = useState(false);
  const [visited, visit] = useState(false);
  const [fold, collapse] = useState(false);
  if (closed || (!spawn.active && !strategy.active)) return null;
  const g = ctl.game;
  const step = lesson(spawn.active, g.human.tiles - ctl.tutorialStartTiles, strategy.sites, visited);
  const city = strategy.sites.find(s => s.type === 'city');
  const building = mode.kind === 'build' && mode.type === 'city';
  const constructing = city && city.progress !== null;
  const [title, body, action, handle] = ((): [string, string, string, () => void] => {
    switch (step) {
      case 1: return ['Choisis ton départ', spawn.spawned
        ? 'Ta couleur indique ta nation. Tu peux encore changer de position.'
        : 'Clique sur une terre libre près d’une côte. Tu as tout ton temps.',
        spawn.spawned ? 'Commencer' : 'Placement auto', () => ctl.startPlay()];
      case 2: return ['Étends ton territoire',
        'Clique sur une terre neutre voisine. La jauge en bas règle la part envoyée. Gagne dix cases.',
        'Voir ma nation', () => ctl.focusHome()];
      case 3: return ['Fonde une ville', building
        ? 'Clique sur une case à ta couleur pour poser la ville. Le chantier dure quelques secondes.'
        : 'Ta ville augmente tes revenus et ta capacité. Tu as un budget de départ pour apprendre.',
        building ? 'Recentrer' : 'Choisir la ville', () => building ? ctl.focusHome() : ctl.selectBuild('city')];
      case 4: return ['Améliore ta ville', constructing
        ? 'Le fanion marque tes bâtiments. Travaux en cours · ' + city.progress + ' %'
        : 'Ouvre Mes bâtiments avec I. Clique sur la flèche dorée de ta ville, ou survole-la et appuie sur U.',
        managing ? 'Voir ma ville' : 'Mes bâtiments', () => {
          if (!managing) ctl.toggleSites();
          if (city) ctl.renderer.focus(city.tile, 22);
        }];
      case 5: return ['Repère les relais', 'La mini-carte montre le monde. Les losanges A, B et C sont les objectifs. Repère le premier.',
        'Voir le relais A', () => { ctl.renderer.focus(g.relays[0], 10); visit(true); }];
      default: return ['À toi de jouer', 'Dès la douzième minute, tiens deux relais pendant ' + HOLD_SECONDS +
        ' s ou élimine tes rivaux. Face à un adversaire, ses réserves freinent ta progression.',
        'Continuer', () => { ctl.focusHome(); close(true); }];
    }
  })();
  return <section className="coach panel" aria-label="Tutoriel">
    <div><button type="button" className="coach-heading" aria-expanded={!fold} onClick={() => collapse(!fold)}>
      <b>{step}/6</b> {title} <span>{fold ? '+' : '−'}</span>
    </button>{step !== 1 && <button aria-label="Fermer le tutoriel" onClick={() => close(true)}>×</button>}</div>
    {!fold && <><p aria-live="polite">{body}</p>
      <button className="primary" type="button" onClick={handle}>{action}</button></>}
  </section>;
}
