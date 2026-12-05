// Public site header: the Huddlex logo, five primary links (Home, Jobs, Services ▾,
// FAQ, Contact Us), the light/dark toggle, Sign In and the Request Talent button.
import { useEffect, useRef, useState } from 'react';
import { HuddleLogo } from '../Brand';

const SERVICE_LINKS = [
  ['it-recruitment', 'IT & Tech Recruitment'],
  ['permanent', 'Permanent Staffing'],
  ['sourcing', 'Talent Sourcing & Screening'],
  ['partnership', 'Recruitment Partnerships'],
];

const Ico = ({ d, className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {[].concat(d).map((p) => <path key={p} d={p} />)}
  </svg>
);
const SUN = ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'];
const MOON = ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'];
const MENU = ['M4 6h16', 'M4 12h16', 'M4 18h16'];
const CLOSE = ['M18 6 6 18', 'M6 6l12 12'];
const DOWN = ['m6 9 6 6 6-6'];

/**
 * @param {{ activeRoute: string, goHome: (anchor?: string) => void, darkMode: boolean, setDarkMode: (on: boolean) => void }} props
 */
export function SiteHeader({ activeRoute, goHome, darkMode, setDarkMode }) {
  const [menu, setMenu] = useState(false);
  const [svc, setSvc] = useState(false);
  const svcRef = useRef(null);
  useEffect(() => {
    if (!svc) return undefined;
    const onDoc = (e) => { if (!svcRef.current?.contains(e.target)) setSvc(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setSvc(false); svcRef.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [svc]);

  const go = (anchor) => (e) => { e.preventDefault(); setMenu(false); setSvc(false); goHome(anchor); };
  const link = 'text-sm font-semibold text-slate-600 hover:text-[#1E6BFF] dark:text-slate-300 dark:hover:text-white transition-colors';
  const isHome = activeRoute === 'home';

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90" data-testid="site-header">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <a href="/" onClick={go('')} aria-label="Huddlex home" className="hl-brandmark rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6BFF]">
          <HuddleLogo />
        </a>

        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7">
          <a href="/" onClick={go('')} className={link} aria-current={isHome ? 'page' : undefined}>Home</a>
          <a href="/#jobs" onClick={go('jobs')} className={link}>Jobs</a>
          <div ref={svcRef} className="relative">
            <button type="button" className={`${link} inline-flex items-center gap-1`} aria-expanded={svc} aria-controls="services-menu" onClick={() => setSvc((v) => !v)} data-testid="nav-services">
              Services <Ico d={DOWN} className={`w-3.5 h-3.5 transition-transform ${svc ? 'rotate-180' : ''}`} />
            </button>
            {svc && (
              <div id="services-menu" className="absolute left-1/2 -translate-x-1/2 top-full mt-3 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                <ul>
                  {SERVICE_LINKS.map(([id, label]) => (
                    <li key={id}><a href={`/#service-${id}`} onClick={go(`service-${id}`)} className="block rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800">{label}</a></li>
                  ))}
                </ul>
                <a href="/#services" onClick={go('services')} className="mt-1 block rounded-xl border-t border-slate-100 dark:border-slate-800 px-3 py-2.5 text-xs font-bold text-[#1E6BFF]">All recruitment services →</a>
              </div>
            )}
          </div>
          <a href="/#faq" onClick={go('faq')} className={link}>FAQ</a>
          <a href="/#contact" onClick={go('contact')} className={link}>Contact Us</a>
        </nav>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setDarkMode(!darkMode)} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-slate-800">
            <Ico d={darkMode ? SUN : MOON} />
          </button>
          <a href="/login" className="hidden sm:inline-flex px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" data-testid="nav-sign-in">
            Sign In
          </a>
          <a href="/#contact" onClick={go('contact')} className="inline-flex px-4 py-2 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-sm font-bold" data-testid="nav-request-talent">
            Request Talent
          </a>
          <button type="button" onClick={() => setMenu((v) => !v)} aria-label={menu ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menu} aria-controls="mobile-menu"
            className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <Ico d={menu ? CLOSE : MENU} />
          </button>
        </div>
      </div>

      {menu && (
        <nav id="mobile-menu" aria-label="Mobile navigation" className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
          <ul className="space-y-1 text-sm font-semibold">
            <li><a href="/" onClick={go('')} className="block py-2">Home</a></li>
            <li><a href="/#jobs" onClick={go('jobs')} className="block py-2">Jobs</a></li>
            <li>
              <a href="/#services" onClick={go('services')} className="block py-2">Services</a>
              <ul className="ml-3 border-l border-slate-200 dark:border-slate-800 pl-3">
                {SERVICE_LINKS.map(([id, label]) => <li key={id}><a href={`/#service-${id}`} onClick={go(`service-${id}`)} className="block py-1.5 text-slate-600 dark:text-slate-400">{label}</a></li>)}
              </ul>
            </li>
            <li><a href="/#faq" onClick={go('faq')} className="block py-2">FAQ</a></li>
            <li><a href="/#contact" onClick={go('contact')} className="block py-2">Contact Us</a></li>
          </ul>
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <a href="/login" className="flex-1 py-2.5 text-center rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold">Sign In</a>
            <a href="/#contact" onClick={go('contact')} className="flex-1 py-2.5 text-center rounded-xl bg-[#1E6BFF] text-white text-sm font-bold">Request Talent</a>
          </div>
        </nav>
      )}
    </header>
  );
}
