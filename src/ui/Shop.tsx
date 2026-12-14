import { Icon } from './MenuIcon';
import type { Profile } from './profiles';
import './shop.css';

export type ShopItem = {
  id: string; kind: 'grade' | 'skin' | 'emblem'; name: string; description: string;
  price: number; days: number; color: string; includes: string[];
};
export type ShopInfo = { enabled: boolean; preview?: boolean; notice?: string; items?: ShopItem[]; included?: ShopItem[] };

const euros = (cents: number) => (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const SECTIONS: [ShopItem['kind'], string, string][] = [
  ['grade', 'Grades', 'Un badge à côté de votre nom et plusieurs objets compris.'],
  ['skin', 'Skins', 'Personnalisez votre nation, vos tirs et votre flotte.'],
  ['emblem', 'Insignes', 'Un symbole affiché à côté de votre nom.'],
];

/** Boutique des joueurs. Le paiement n'est pas encore ouvert : les articles sont présentés sans achat. */
export function Shop({ info, profile }: { info: ShopInfo; profile: Profile | null }) {
  const items = info.items ?? [];
  const names = new Map([...items, ...(info.included ?? [])].map(i => [i.id, i.name]));
  const owned = new Set(profile?.items ?? []);
  return <section className="shop">
    <div className="section-title">
      <h1>Boutique</h1>
      {profile?.grade && <span className="shop-grade">Votre grade : <b>{names.get(profile.grade.id) ?? profile.grade.id}</b>
        {profile.grade.until ? ' · jusqu’au ' + new Date(profile.grade.until).toLocaleDateString('fr-FR') : ' · à vie'}</span>}
    </div>
    {info.preview && <p className="shop-preview" role="status"><Icon name="lock" size={17}/>
      Aperçu réservé à l’équipe : la boutique est fermée aux joueurs. Ouvrez-la depuis Admin → Boutique.</p>}
    {info.notice && <p className="shop-notice">{info.notice}</p>}
    <p className="shop-soon">Les achats ouvriront prochainement. Ils seront liés à votre profil{profile ? '' : ' : créez-en un pour en profiter'}.
      Ces objets sont uniquement esthétiques et ne donnent aucun avantage en partie.</p>
    {SECTIONS.map(([kind, title, hint]) => {
      const group = items.filter(i => i.kind === kind);
      return group.length > 0 && <div key={kind} className={'shop-section ' + kind}>
        <h2>{title}</h2><p>{hint}</p>
        <ul>{group.map(i => {
          const mine = kind === 'grade' ? profile?.grade?.id === i.id : owned.has(i.id);
          return <li key={i.id} className="card" style={i.color ? { borderTopColor: i.color } : undefined}>
            <h3 style={i.color ? { color: i.color } : undefined}>{i.name}</h3>
            {i.description && <p>{i.description}</p>}
            {i.includes.length > 0 && <ul className="shop-includes">{i.includes.map(id => <li key={id}><Icon name="check" size={15}/>{names.get(id) ?? id}</li>)}</ul>}
            <div className="shop-buy">
              <span><b>{euros(i.price)}</b>{kind === 'grade' ? (i.days ? ' / ' + i.days + ' jours' : ' · à vie') : ''}</span>
              {mine ? <button disabled><Icon name="check" size={16}/>{kind === 'grade' ? 'Votre grade' : 'Possédé'}</button> :
                <button disabled title="Le paiement sera ouvert prochainement">Bientôt disponible</button>}
            </div>
          </li>;
        })}</ul>
      </div>;
    })}
    {!items.length && <p>Aucun article en vente pour le moment.</p>}
  </section>;
}
