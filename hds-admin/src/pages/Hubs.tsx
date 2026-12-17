import { Link } from 'react-router-dom';
import { NAV } from '../components/Layout';
import { PageHead } from '../components/Layout';
import { Icon } from '../components/Icon';

const HINTS: Record<string, string> = {
  '/pilot': 'Price test with six local prospects',
  '/launch': 'Shared tasks and owners',
  '/partners': 'Venues, DJs, planners and suppliers',
  '/budget': 'Startup budget and what is left',
  '/pricing': 'Calculator, scenarios and quotes',
  '/expenses': 'Bills, receipts and reimbursements',
  '/listings': 'Supplier and competitor listings',
  '/research': 'All research sources and decisions',
  '/media': 'Photos, recordings, proofs, receipts',
};

function Hub({ title, intro, items }: { title: string; intro: string; items: { to: string; label: string; icon: string }[] }) {
  return (
    <>
      <PageHead title={title} intro={intro} />
      <div className="hub">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className="hub-item">
            <Icon name={i.icon} size={22} />
            <span>
              <strong>{i.label}</strong>
              <span className="small muted">{HINTS[i.to] ?? ''}</span>
            </span>
            <Icon name="chevron" size={16} />
          </Link>
        ))}
      </div>
    </>
  );
}

export function Library() {
  const items = NAV.find((g) => g.group === 'Library')!.items;
  return <Hub title="Library" intro="Saved listings, research and media." items={items} />;
}

export function More() {
  const items = NAV.filter((g) => g.group !== 'Library')
    .flatMap((g) => g.items)
    .filter((i) => i.to !== '/' && i.to !== '/bookings');
  return <Hub title="More" intro="Everything else in the admin." items={[...items, { to: '/settings', label: 'Settings', icon: 'settings' }]} />;
}
