import { useEffect, useState, useRef } from 'react';
import {
  LayoutDashboard,
  Megaphone,
  Inbox,
  Users,
  Store,
  TicketCheck,
  ReceiptText,
  Wallet,
  Send,
  Settings2,
  ScrollText,
  LogOut,
  PanelLeft,
  ChevronRight,
  Bell,
  Menu,
  X,
  Plus,
  CalendarDays,
  ChevronDown,
  RefreshCw,
  Coffee,
} from 'lucide-react';
import { Integrations, Reports } from './Operations';
import { ChartColumn, Plug } from 'lucide-react';
import { TestInbox } from './TestInbox';
import { Ticket, Mail } from 'lucide-react';
import { Dashboard } from './Dashboard';
import { Records } from './Records';
import { Staff } from './Staff';
import { DeliverySettings } from './DeliverySettings';
import { Deliveries } from './Deliveries';
import { Redemptions } from './Redemptions';
import '@fontsource-variable/inter';
import './admin.css';
import { Logo, Copyright } from './Brand';

import { type Api, initials } from './AdminShared';
const groups = [
  [
    'Campaign operations',
    [
      ['Overview', LayoutDashboard],
      ['Requests', Inbox],
      ['Vouchers', Ticket],
      ['Campaigns', Megaphone],
    ],
  ],
  [
    'People and branches',
    [
      ['Customers', Users],
      ['Partners', Store],
    ],
  ],
  [
    'Redemption and settlement',
    [
      ['Redemptions', TicketCheck],
      ['Receipts', ReceiptText],
      ['Payouts', Wallet],
      ['Reports', ChartColumn],
    ],
  ],
  [
    'System administration',
    [
      ['Deliveries', Send],
      ['Inbox', Mail],
      ['Integrations', Plug],
      ['Audit', ScrollText],
      ['Settings', Settings2],
    ],
  ],
] as const;
const titles: Record<string, string> = { Inbox: 'Test Inbox', Overview: 'Dashboard', Audit: 'Audit log' };
const sections = groups.flatMap(([, links]) => links.map(([name]) => name));
const current = () =>
  /^#settings\/(users|delivery)$/.test(location.hash)
    ? 'Settings'
    : /^#(?:outlets$|partners(?:\/|$))/.test(location.hash)
      ? 'Partners'
      : (sections.find(
          (s) =>
            location.hash.replace(
              /^(#(?:requests|vouchers|customers|redemptions))\/[0-9a-f-]{36}$/i,
              '$1',
            ) === `#${s.toLowerCase()}`,
        ) ?? 'Overview');
export function Admin({
  api,
  user,
  error,
  logout,
  localInbox,
}: {
  localInbox: boolean;
  api: Api;
  user: { name: string; superUser?: boolean; staffAccess?: boolean };
  error: string;
  logout: () => void;
}) {
  const [page, setPage] = useState<string>(current),
    [mobile, setMobile] = useState(false),
    [compact, setCompact] = useState(false);
  const [alerts, setAlerts] = useState(false),
    [hours, setHours] = useState('24'),
    [rev, setRev] = useState(0),
    [data, setData] = useState<import('./Dashboard').DashboardData | null>(),
    [issue, setIssue] = useState('');
  const [creating, setCreating] = useState(false);
  const [delivery, setDelivery] = useState<'test' | 'live'>();
  useEffect(() => {
    let seq = 0;
    function refresh() {
      const request = ++seq;
      api('/admin/delivery-settings/access')
        .then((x) => {
          if (request === seq) setDelivery(x.mode);
        })
        .catch(() => {
          if (request === seq) setDelivery(undefined);
        });
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('delivery-change', refresh);
    return () => {
      seq++;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('delivery-change', refresh);
    };
  }, [api]);
  const menu = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    function change() {
      setPage(current());
      setCreating(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    if (mobile) menu.current?.showModal();
    else menu.current?.close();
  }, [mobile]);
  useEffect(() => {
    let alive = true;
    setIssue('');
    api(`/admin/dashboard?hours=${hours}`)
      .then((x) => {
        if (alive) setData(x);
      })
      .catch((e) => {
        if (alive) setIssue(e.message);
      });
    return () => {
      alive = false;
    };
  }, [hours, rev, page, api]);
  function go(s: string, create = false) {
    setMobile(false);
    setAlerts(false);
    setPage(s);
    setCreating(create);
    if (current() !== s) history.pushState(null, '', `#${s.toLowerCase()}`);
    else if (s === 'Partners' && location.hash !== '#partners') location.hash = 'partners';
    window.scrollTo(0, 0);
  }
  const tasks = data?.tasks ?? {};
  const nav = (
    <nav aria-label="Administration">
      {groups.map(([group, links]) => (
        <div key={group}>
          <small>{group}</small>
          {links
            .filter(([name]) => name !== 'Inbox' || localInbox)
            .map(([name, Icon]) => (
              <button
                aria-label={name}
                title={name}
                key={name}
                aria-current={page === name ? 'page' : undefined}
                onClick={() => go(name)}
              >
                <Icon />
                <span>{titles[name] && name !== 'Overview' ? titles[name] : name}</span>
                {['Requests', 'Receipts'].includes(name) && Number(tasks[name.toLowerCase()]) > 0 && (
                  <b>{tasks[name.toLowerCase()]}</b>
                )}
              </button>
            ))}
        </div>
      ))}
    </nav>
  );
  const brand = (
    <div className="brand">
      <Logo />
    </div>
  );
  const notices = [
    ['Requests', 'Requests to review'],
    ['Receipts', 'Receipts to check'],
    ['Payouts', 'Batches to approve'],
    ['Deliveries', 'Failed deliveries'],
  ];
  return (
    <div className={`console${compact ? ' compact' : ''}`}>
      <div className="rail">
        {brand}
        {nav}
        <button className="exit" title="Sign out" aria-label="Sign out" onClick={logout}>
          <LogOut />
          <span>Sign out</span>
        </button>
      </div>
      <dialog className="drawer" ref={menu} onClose={() => setMobile(false)}>
        <button className="closeNav" aria-label="Close menu" onClick={() => setMobile(false)}>
          <X />
        </button>
        {brand}
        {mobile && nav}
      </dialog>
      <div className="desk">
        <div className="bar">
          <button
            className="iconBtn desktopOnly"
            aria-label="Toggle sidebar"
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft />
          </button>
          <button className="iconBtn mobileOnly" aria-label="Open menu" onClick={() => setMobile(true)}>
            <Menu />
          </button>
          <div className="crumb">
            <Coffee /> Coffee &amp; Food <ChevronRight />
            <strong>{page}</strong>
          </div>
          <div className="barEnd">
            {delivery && (
              <span className="mode" data-delivery={delivery}>
                {delivery === 'live' ? 'Live delivery' : 'Test delivery'}
              </span>
            )}
            <button
              className="iconBtn bell"
              aria-label="Notifications"
              aria-expanded={alerts}
              onClick={() => setAlerts(!alerts)}
            >
              <Bell />
              {Object.values(tasks).some((n) => Number(n) > 0) && <i />}
            </button>
            {alerts && (
              <>
                <button
                  className="dismiss"
                  aria-label="Dismiss notifications"
                  onClick={() => setAlerts(false)}
                />
                <div className="notices">
                  <h3>Needs attention</h3>
                  {notices.map(([name, label]) => (
                    <button key={name} onClick={() => go(name)}>
                      {label}
                      <b>{tasks[name.toLowerCase()] ?? 0}</b>
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="profile">
              <span className="avatar">{initials(user.name)}</span>
              <div>
                <strong>{user.name}</strong>
                <small>Administrator</small>
              </div>
            </div>
            <button className="iconBtn mobileOnly" aria-label="Sign out" onClick={logout}>
              <LogOut />
            </button>
          </div>
        </div>
        <div className="canvas">
          {page !== 'Redemptions' && (
            <div className="titleRow">
              <h1>{titles[page] ?? page}</h1>
              {page === 'Overview' && (
                <div className="tools">
                  <button
                    className="iconBtn"
                    aria-label="Refresh dashboard"
                    onClick={() => {
                      setData(null);
                      setRev(rev + 1);
                    }}
                  >
                    <RefreshCw />
                  </button>
                  <div className="period">
                    <CalendarDays />
                    <select
                      aria-label="Dashboard date range"
                      value={hours}
                      onChange={(e) => {
                        setData(null);
                        setHours(e.target.value);
                      }}
                    >
                      <option value="24">Last 24 hours</option>
                      <option value="168">Last 7 days</option>
                      <option value="720">Last 30 days</option>
                    </select>
                    <ChevronDown />
                  </div>
                  <button onClick={() => go('Campaigns', true)}>
                    <Plus />
                    New campaign
                  </button>
                </div>
              )}
            </div>
          )}
          {(error || issue) && (
            <p className="error" role="alert">
              {error || issue}
            </p>
          )}
          {page === 'Overview' ? (
            data ? (
              <Dashboard data={data} go={go} api={api} />
            ) : (
              !issue && <p role="status">Loading dashboard…</p>
            )
          ) : page === 'Reports' ? (
            <Reports api={api} />
          ) : page === 'Integrations' ? (
            <Integrations api={api} />
          ) : page === 'Inbox' ? (
            localInbox ? (
              <TestInbox api={api} />
            ) : (
              <p>Available to the local demo administrator only.</p>
            )
          ) : page === 'Settings' ? (
            <SettingsPages api={api} staff={!!user.staffAccess} />
          ) : page === 'Deliveries' ? (
            <div className="panel padded deliveryPage">
              <Deliveries api={api} />
            </div>
          ) : page === 'Redemptions' ? (
            <Redemptions api={api} />
          ) : (
            <Records
              superUser={!!user.superUser}
              key={page}
              api={api}
              page={page}
              create={creating}
              changed={() => setRev((n) => n + 1)}
            />
          )}
        </div>
        <Copyright />
      </div>
    </div>
  );
}

function SettingsPages({ api, staff }: { api: Api; staff: boolean }) {
  const [route, setRoute] = useState(location.hash);
  useEffect(() => {
    const update = () => setRoute(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const users = staff && route !== '#settings/delivery';
  return (
    <div className="configArea">
      <div className="configLinks" role="navigation" aria-label="Settings">
        {staff && (
          <a href="#settings/users" aria-current={users ? 'page' : undefined}>
            <Users size={17} />
            Add Users
          </a>
        )}
        <a href="#settings/delivery" aria-current={!users ? 'page' : undefined}>
          <Mail size={17} />
          Email &amp; SMS
        </a>
      </div>
      {users ? (
        <div className="panel padded userSetup">
          <Staff api={api} create />
        </div>
      ) : (
        <div className="panel padded settingsPage">
          <DeliverySettings api={api} />
        </div>
      )}
    </div>
  );
}
