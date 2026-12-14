import { useState, type ReactNode } from 'react';
import {
  AID_COOLDOWN_SECONDS, AID_SHARE, ALLIANCE_RENEW_SECONDS, ALLIANCE_REQUEST_SECONDS, ALLIANCE_SECONDS, BATTERY_RANGE, BOAT_MIN_TROOPS, BUILDINGS, BUILDING_TYPES,
  CARGO_LOOT, ELIMINATION_LOOT, MARKET_FEE, MARKET_FEE_PORT, MAP_TYPES, MAX_ALLIES, MAX_BOATS, NUKES, NUKE_TYPES, SHELTER_RADIUS,
  SILO_CAPACITY, SILO_COOLDOWN, TPS, TRAITOR_SECONDS,
} from '../game/constants';
import type { BuildingType } from '../game/constants';
import { buildingIconUrl, miscIconUrl, nukeIconUrl } from '../render/icons';
import { RAIN_PENALTY } from '../game/weather';
import { CAMPAIGN_MINUTES, HOLD_SECONDS, RUSH_BONUS, RUSH_COST, RUSH_SECONDS, WOOD_CAP } from '../game/strategy';
import { BuildingArt } from './BuildingArt';
import { kbd } from './icons';

const HIco = ({ src }: { src: string }) => <img className="h-ico" src={src} alt="" />;

/** Raccourcis réellement câblés dans controller.ts (onKey et souris). */
function controls(): [ReactNode, string][] {
  const builds = BUILDING_TYPES.map((t) => BUILDINGS[t].hotkey);
  const nukes = NUKE_TYPES.map((n) => NUKES[n].key.toUpperCase());
  return [
    [kbd('Clic gauche'), 'Attaquer, ou débarquer sur une côte sans frontière'],
    [kbd('Clic droit'), 'Menu d’actions : construire, bombarder, alliance'],
    [kbd('Glisser'), 'Déplacer la carte avec un doigt sur mobile, à la souris ou avec deux doigts sur le pavé tactile'],
    [[...kbd('Clic droit'), ' + ', ...kbd('glisser')], 'Faire pivoter la caméra (lacet et inclinaison)'],
    [[...kbd('Alt'), ' + ', ...kbd('glisser')], 'Idem, sans clic droit'],
    [[...kbd('Q'), ' ', ...kbd('E'), ' ', ...kbd('←'), ' ', ...kbd('→')], 'Pivoter la caméra'],
    [[...kbd('N')], 'Nord en haut (bouton boussole sous le zoom)'],
    [[...kbd('Molette'), ' ', ...kbd('+'), ' ', ...kbd('−')], 'Zoomer ou dézoomer, y compris par pincement à deux doigts'],
    [[...kbd(builds[0]!), ' – ', ...kbd(builds[builds.length - 1]!)], 'Choisir un bâtiment'],
    [kbd(...nukes), 'Choisir une bombe'],
    [kbd('I'), 'Retrouver ses bâtiments et les améliorer depuis la carte ou la liste'],
    [kbd('U'), 'Améliorer le bâtiment survolé ou changer la parabole pendant la visée'],
    [[...kbd('↑'), ' ', ...kbd('↓')], 'Troupes envoyées ± 10 %'],
    [kbd('R'), 'Radio multijoueur. Survolez une nation pour lui écrire en privé.'],
    [kbd('G'), 'Carte étendue, masquer ou afficher les panneaux latéraux'],
    [kbd('B'), 'Flotte et aperçu du trajet'],
    [kbd('V'), 'Couper ou rétablir le son'],
    [kbd('M'), 'Marché mondial : acheter ou vendre métal et uranium'],
    [kbd('Espace'), 'Centrer sur votre nation. Cliquez sur la mini-carte pour déplacer la vue sans changer le zoom.'],
    [[...kbd('F'), ' ', ...kbd('0')], 'Vue d’ensemble (boutons ⤢ + − sous le HUD)'],
    [kbd('P'), 'Pause'],
    [kbd('H'), 'Aide'],
    [kbd('Échap'), 'Annuler l’action en cours, sinon menu'],
  ];
}

export function KeysList({ compact = false }: { compact?: boolean }) {
  return (
    <div className={'keys-list' + (compact ? ' compact' : '')}>
      {controls().map(([k, v], i) => (
        <div className="row" key={i} style={{ display: 'contents' }}>
          <div className="k">{k}</div>
          <div className="v">{v}</div>
        </div>
      ))}
    </div>
  );
}

function BuildingRow({ t, art }: { t: BuildingType; art: boolean }) {
  const d = BUILDINGS[t];
  return (
    <li>
      {art ? <BuildingArt type={t}/> : <HIco src={buildingIconUrl(t, undefined, 40)} />}
      <div>
        <b>{d.name}</b> {kbd(d.hotkey)}
        <br />
        <span>{d.desc}</span>
      </div>
    </li>
  );
}

const chapters = {
  start: 'Premiers pas', world: 'Cartes et bâtiments', diplomacy: 'Alliances et marché',
  sea: 'Navigation', defense: 'Défense et nucléaire', keys: 'Raccourcis',
};
type Chapter = keyof typeof chapters;

export function Guide() {
  const [chapter, choose] = useState<Chapter>('start');
  return <section className="guide">
    <h2>Guide de jeu</h2>
    <div role="group" aria-label="Chapitres">
      {(Object.keys(chapters) as Chapter[]).map(key =>
        <button key={key} aria-pressed={key === chapter} onClick={() => choose(key)}>{chapters[key]}</button>)}
    </div>
    <HelpBody topic={chapter}/>
  </section>;
}

export function HelpBody({ topic }: { topic?: Chapter }) {
  const min = (s: number) => Math.round(s / 60);
  return (
    <div className="help">
      {(!topic || topic === 'start') && <article className="h-card">
        <h3>Développer sa nation</h3>
        <p>Les forêts saines et non bâties produisent des crédits. Toutes les dix cases forestières, vos chantiers accélèrent de 2 %, jusqu’à 30 %. Les cratères ne produisent rien.</p>
        <p>Dans <b>Nation → Forêts</b>, activez la coupe pour stocker jusqu’à {WOOD_CAP} bois. Chaque bois récolté abat un arbre sur votre territoire : les clairières s’étendent, une parcelle rasée ne compte plus comme forêt, et les arbres repoussent en deux minutes environ. La coupe réduit de moitié les crédits forestiers et s’arrête quand le stock est plein. Dépensez {RUSH_COST} bois pour accélérer tous vos chantiers de {RUSH_BONUS} % pendant {RUSH_SECONDS} s, y compris ceux que vous lancerez entre-temps. Aucun bâtiment n’exige de bois.</p>
        <p>Les fanions à votre couleur signalent vos bâtiments. Ouvrez <b>Mes bâtiments</b> avec {kbd('I')} pour les retrouver, filtrer les améliorations disponibles et lancer plusieurs chantiers. Cliquez sur la flèche dorée dans la liste ou sur la carte. Chaque ville évolue jusqu’au niveau VI et gagne 6 crédits/s et 1 250 places par palier. Les autres bâtiments ont trois niveaux. La production continue pendant les travaux. La capture transfère le chantier.</p>
        <p>Après avoir atteint 200 cases, perdre 35 % de votre territoire maximal débloque une réserve à usage unique. Choisissez des renforts ou de quoi reconstruire.</p>
        <p>Dans <b>Multijoueur</b>, rejoignez un salon public, saisissez un code ou créez votre propre salon. Dans la salle d’attente, cliquez sur le code pour le copier ou sur <b>Copier le lien</b> pour inviter directement vos amis. La partie continue dans les menus. Si vous quittez, une IA reprend votre nation.</p>
        <p>En partie, ouvrez <b>Radio</b> ou appuyez sur {kbd('R')}. Choisissez tous les joueurs, vos alliés ou une nation. Touchez une réponse rapide pour l’envoyer, ou écrivez votre message. L’épingle permet de joindre une position. Touchez un repère reçu pour le retrouver sur la carte. La cloche coupe les notifications.</p>
      </article>}
      {(!topic || topic === 'start') && <article className="h-card">
        <h3>{!topic && '🗺️ '}Conquérir</h3>
        <p>
          Cliquez sur une nation au classement pour la localiser. <b>Moi</b> ou {kbd('Espace')} vous ramène chez vous et {kbd('F')} rétablit la vue globale. Cliquez sur la mini-carte pour déplacer la caméra.
        </p>
        <p>
          À défense égale, une case de montagne demande <b>4,5 fois</b> l’effectif nécessaire en plaine. Contournez les sommets pour économiser vos forces.
        </p>
        <p>
          Choisissez votre point de départ, puis <b>cliquez</b> sur une terre neutre ou un voisin pour l’attaquer avec la part de troupes réglée en
          bas. La vitesse en cases par seconde dépend des soldats engagés sur ce front et des réserves adverses. Un renfort fait avancer le front plus vite. Seules les troupes disponibles défendent le territoire. Le total inclut aussi les troupes au front et en mer.
        </p>
        <p>
          Le compteur reste sur la cible ou la plage de débarquement et indique les survivants. Cliquez sur <b>↶</b> ou <b>Retraite</b> dans Votre nation pour les rappeler
          sans rendre les cases conquises. Cliquez sur le nom de l’opération pour la retrouver sur la carte.
          Un nouveau clic sur la même nation ou les terres neutres renforce et réoriente le front.
        </p>
        <p>
          En cas d’attaque, le compteur rouge reste au point d’entrée. Cliquez dessus ou sur <b>Contrer</b> dans Votre nation pour vous défendre.
          Le curseur fixe le maximum à engager. Le surplus reste disponible.
        </p>
        <p>
          Sans ville, vos terres permettent de recruter jusqu’à <b>3 000 soldats</b>. Les abris et batteries ajoutent au plus 1 000 places en tout. Une ville apporte 2 500 places, puis 1 250 de plus par niveau. Sa perte touche aussi les unités au front et en mer.
        </p>
        <p>
          Survolez un bâtiment et appuyez sur {kbd('U')} ou utilisez {kbd('Maj')} + clic pour l’améliorer. Sur écran tactile, touchez le bâtiment puis <b>Améliorer</b>.
        </p>
        <p>
          Les <b>enclaves</b> sont hachurées en orange. Ces terres entièrement encerclées coûtent 55 % de moins à prendre. Rouvrez un passage vers une côte, une terre neutre ou un allié pour restaurer la défense.
        </p>
        <p>
          Sur la carte et la mini-carte, le cercle bleu clair marque une averse mobile. Les fronts terrestres
          qui la traversent avancent {RAIN_PENALTY} % moins vite. Les navires conservent leur vitesse.
          <br/>Gagnez en restant la dernière nation en vie ou en tenant <b>deux relais sur trois pendant {HOLD_SECONDS} secondes</b>.
          Cliquez sur A, B ou C pour les repérer. Un clic sur la terre à conquérir oriente votre progression.
          En campagne longue, le décompte ne commence qu’à {CAMPAIGN_MINUTES} minutes de jeu. La perte de la majorité remet le compteur à zéro.
        </p>
        <p>
          Prenez la <b>dernière case</b> d’une nation pour recevoir {Math.round(ELIMINATION_LOOT * 100)} % de ses crédits restants
          (arrondis à l’entier inférieur), de son métal et de son uranium. Consultez <b>Votre nation → Butin</b> pour le détail de chaque conquête.
        </p>
      </article>}
      {(!topic || topic === 'diplomacy') && <article className="h-card">
        <h3>
          <HIco src={miscIconUrl('alliance', 40)} /> Alliances
        </h3>
        <p>
          <b>Clic droit</b> sur le territoire d’un joueur → <b>Proposer une alliance</b>. Il a {ALLIANCE_REQUEST_SECONDS} s pour répondre ; les
          demandes reçues s’affichent avec Accepter / Refuser.
        </p>
        <p>
          Une alliance dure <b>{min(ALLIANCE_SECONDS)} min</b>, se prolonge dans la dernière minute
          {ALLIANCE_RENEW_SECONDS === 60 ? '' : ` (${ALLIANCE_RENEW_SECONDS} s)`}, et vous en avez <b>{MAX_ALLIES} au plus</b>. On ne peut ni
          attaquer ni bombarder un allié, et les cargos d’un allié rapportent plus.
        </p>
        <p>
          Dans la carte de l’allié, <b>Aide</b> lui envoie {Math.round(AID_SHARE * 100)} % de vos troupes, crédits ou métal. Un seul envoi toutes
          les {AID_COOLDOWN_SECONDS} s, toutes ressources confondues. Il ne reçoit pas plus de troupes que son armée ne peut en loger, et l’uranium ne se donne pas.
        </p>
        <p>
          La <b>rompre</b> fait de vous un traître pendant {min(TRAITOR_SECONDS)} min : plus personne ne s’allie avec vous, et la victime s’en
          souvient.
        </p>
      </article>}
      {(!topic || topic === 'sea') && <article className="h-card">
        <h3>
          <HIco src={miscIconUrl('boat', 40)} /> Débarquements
        </h3>
        <p>
          Cliquez une <b>côte</b> que vous ne touchez pas par la terre : un bateau part de votre rivage avec la part de troupes choisie (
          {BOAT_MIN_TROOPS} soldats au moins, {MAX_BOATS} bateaux en mer au plus).
        </p>
        <p>
          Choisissez <b>Flotte</b> ou {kbd('B')} pour voir le trajet et la durée avant de partir. Cliquez sur un navire en mer ou sur sa ligne dans les opérations pour changer son cap. Avec <b>Rappel</b>, il revient par la mer. Les survivants redeviennent disponibles à l’arrivée.
        </p>
        <p>
          Cliquez sur un port puis <b>Créer un croiseur</b>. Choisissez une case en mer. Cliquez sur le navire ou sur son port pour changer de cap. Il protège sa zone automatiquement et regagne des points de vie près de vos ports hors combat. Un par port, trois au maximum.
        </p>
        <p>
          Débarquer coûte plus cher qu’une attaque terrestre, et les bateaux sont lents : ils peuvent être <b>coulés</b> par une bombe ou par une{' '}
          <b>batterie côtière</b> ennemie. Sur les cartes à îles, tout passe par là.
        </p>
      </article>}
      {(!topic || topic === 'world') && <article className={topic ? 'h-card wide' : 'h-card'}>
        <h3>{!topic && '🧭 '}Cartes</h3>
        <ul className="h-plain">
          {MAP_TYPES.map((m) => (
            <li key={m.type}>
              {m.icon} <b>{m.name}</b> — {m.desc}
            </li>
          ))}
        </ul>
        <p>
          La caméra est libre : <b>clic droit + glisser</b> (ou <b>Alt + glisser</b>, ou <b>Q / E</b>) pour la faire pivoter, <b>molette</b> pour
          zoomer, la <b>boussole</b> remet le nord en haut.
        </p>
      </article>}
      {(!topic || topic === 'world') && <article className="h-card wide">
        <h3>{!topic && '🏗️ '}Bâtiments</h3>
        <ul className="h-list">
          {BUILDING_TYPES.map((t) => (
            <BuildingRow art={!!topic} key={t} t={t} />
          ))}
        </ul>
        <p>
          Les mines se posent sur les gisements de métal et d’uranium (l’uranium est indispensable aux bombes), les <b>puits de pétrole</b> sur un
          gisement de pétrole : ils rapportent des crédits en continu.
        </p>
      </article>}
      {(!topic || topic === 'sea') && <article className="h-card">
        <h3>
          <HIco src={miscIconUrl('cargo', 40)} /> Ports et cargos
        </h3>
        <p>
          Un <b>port de commerce</b> se bâtit sur une côte de pleine mer (pas sur un lac). Il envoie des <b>cargos</b> vers les autres ports : plus
          la route est longue, plus la livraison rapporte, et davantage encore avec un <b>allié</b>.
        </p>
        <p>
          Les <b>batteries côtières</b> ({BATTERY_RANGE} tuiles de portée) coulent les cargos ennemis et en <b>pillent {Math.round(CARGO_LOOT * 100)} %</b>{' '}
          de la cargaison. Protégez vos routes avec les vôtres.
        </p>
      </article>}
      {(!topic || topic === 'diplomacy') && <article className="h-card">
        <h3>
          <HIco src={miscIconUrl('market', 40)} /> Marché mondial
        </h3>
        <p>
          Touche {kbd('M')} ou bouton <b>📈 Marché</b> : achetez ou vendez du <b>métal</b> et de l’<b>uranium</b> contre des crédits. Les cours
          montent quand on achète, baissent quand on vend, et reviennent peu à peu vers leur valeur moyenne.
        </p>
        <p>
          Chaque échange est taxé de {Math.round(MARKET_FEE * 100)} % ; un <b>port</b> en service ramène la taxe à {Math.round(MARKET_FEE_PORT * 100)} %.
          Le prix exact est affiché avant de cliquer. Survolez vos crédits pour le <b>détail de vos revenus</b>.
        </p>
      </article>}
      {(!topic || topic === 'defense') && <article className="h-card">
        <h3>{!topic && '🛖 '}Abri et {!topic && '🎯 '}batterie</h3>
        <p>
          L’<b>abri antiatomique</b> protège la population dans un rayon de {SHELTER_RADIUS} tuiles : le territoire couvert résiste aux bombes,
          perd moins de troupes et subit moins l’hiver nucléaire. Seul un impact en plein cœur le détruit.
        </p>
        <p>
          La <b>batterie côtière</b> couvre {BATTERY_RANGE} cases et gagne 3 cases par niveau. Elle donne la priorité aux invasions de votre côte, puis aux croiseurs ennemis.
        </p>

      </article>}
      {(!topic || topic === 'defense') && <article className="h-card">
        <h3>{!topic && '☢️ '}Nucléaire</h3>
        <p>
          Chaque <b>silo</b> dispose de {SILO_CAPACITY} tirs et en récupère un toutes les {SILO_COOLDOWN / TPS} s.
          Choisissez la taille de la <b>salve</b> avant de cliquer sur la cible. Le prix affiché couvre toute la salve.
          Survolez la carte pour voir la trajectoire depuis chaque silo. La touche <b>U</b> ou le bouton de visée changent la courbe
          (standard, haute ou basse). La hauteur de jeu varie selon la courbe. La durée reste identique.
          Sur écran tactile, touchez la cible pour prévisualiser puis confirmez dans le bandeau.
          Maintenez <b>Maj</b> pour viser plusieurs cases à la suite. Chaque SAM intercepte un projectile par charge et possède autant de charges que son niveau : un SAM de niveau III arrête jusqu’à trois missiles d’une même salve. Les trois niveaux couvrent 24, 30 et 36 cases au sol avec des plafonds de 18, 25 et 32. Survolez la station pour voir son volume et ses charges. Chaque charge se recharge en 8, 7 et 6 secondes, une à la fois. Pendant la visée, les cercles cyan indiquent vos défenses et celles des alliés, les orange celles des adversaires. Les pointillés signalent une station sans charge disponible.
        </p>
        <ul className="h-list">
          {NUKE_TYPES.map((n) => {
            const d = NUKES[n];
            return (
              <li key={n}>
                <HIco src={nukeIconUrl(n, 40)} />
                <div>
                  <b>{d.name}</b> {kbd(d.key.toUpperCase())}
                  <br />
                  <span>Rayon de {d.radius} cases. {d.desc}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <p>
          Une sirène prévient le pays visé. Cliquez sur <b>Voir la cible</b> pour la localiser. Le volume des alertes se règle dans le menu Son.
          Les troupes au front peuvent subir de lourdes pertes, y compris les vôtres. Près d’une côte basse, la mer peut envahir
          le cratère et ouvrir un passage aux navires. Les relais restent sur la terre ferme.
          Chaque explosion nourrit l’<b>hiver nucléaire</b>, qui ralentit l’économie de tous… sauf de ceux qui sont à l’abri.
        </p>
      </article>}
      {(!topic || topic === 'keys') && <article className="h-card wide">
        <h3>{!topic && '⌨️ '}Contrôles</h3>
        <KeysList />
      </article>}
    </div>
  );
}
