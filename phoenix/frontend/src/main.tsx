import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, ChartNoAxesCombined, ChevronDown, ClipboardList, Cpu, Factory, FlaskConical, Gauge,
  GitFork, LayoutDashboard, ListTree, Menu, PanelLeftClose, PanelLeftOpen, ArrowUpRight, Presentation, Settings2, Sigma, Users, Workflow, type LucideIcon } from 'lucide-react';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/lora/600.css';
import icon from '../../branding/phoenix-icon.svg';
import cover from '../../branding/factory-cover.svg';
import { applyTheme, type Theme } from './brand/theme';
import './styles.css';

import { request } from './api/client';
import { Button, Empty, ErrorBox, Panel, Status } from './components/ui';
import { useSimulation } from './hooks/useSimulation';
import { labels, Language, pair, type Locale } from './i18n';
import { DiagnosticsPanel } from './pages/Diagnostics';
const Builder = lazy(() => import('./pages/Builder').then(module => ({ default: module.Builder })));
import { LivePage } from './pages/Live';
const research = () => import('./pages/Research');
const Bench = lazy(() => research().then(module => ({ default: module.Bench })));
const Business = lazy(() => research().then(module => ({ default: module.Business })));
const Lab = lazy(() => research().then(module => ({ default: module.Lab })));
const MathPage = lazy(() => research().then(module => ({ default: module.MathPage })));
const Reports = lazy(() => research().then(module => ({ default: module.Reports })));
import type { Algorithm, Report, Scenario, ScenarioRow } from './types/model';

type Page = keyof typeof labels;
const pages: { id: Page; icon: LucideIcon }[] = [
  { id: 'overview', icon: LayoutDashboard }, { id: 'twin', icon: Workflow }, { id: 'schedule', icon: ListTree },
  { id: 'products', icon: Boxes }, { id: 'equipment', icon: Cpu }, { id: 'workforce', icon: Users },
  { id: 'scenarios', icon: GitFork }, { id: 'diagnostics', icon: ClipboardList }, { id: 'lab', icon: FlaskConical }, { id: 'benchmark', icon: ChartNoAxesCombined },
  { id: 'impact', icon: Gauge }, { id: 'reports', icon: ClipboardList }, { id: 'model', icon: Sigma }, { id: 'settings', icon: Settings2 },
];
const groups = [
  ['Производство', 'Production', pages.slice(0, 6)],
  ['Исследование', 'Research', [pages[6], pages[7], pages[8], pages[9], pages[12]]],
  ['Бизнес', 'Business', [pages[10], pages[11]]],
  ['Демонстрация', 'Demonstration', [{ id: 'demo', icon: Factory }]],
  ['Система', 'System', [pages[13]]],
] as const;
const initialTheme: Theme = localStorage.getItem('phoenix.warm-theme') === 'dark' ? 'dark' : 'light';
applyTheme(initialTheme);
const presentationReturn = new URLSearchParams(location.search).get('return') === 'presentation';

const activePage = (): Page => {
  const fragment = location.hash.slice(1);
  if (Object.prototype.hasOwnProperty.call(labels, fragment)) return fragment as Page;
  const launchPage = new URLSearchParams(location.search).get('view');
  return launchPage === 'demo' ? 'demo' : 'overview';
};
const query = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 12_000 } } });
const livePages = new Set<Page>(['overview', 'twin', 'schedule', 'demo', 'equipment', 'workforce']);
const scenarioPages = new Set<Page>([...livePages, 'scenarios', 'products', 'diagnostics', 'lab']);

function Phoenix() {
  const [page, setPage] = useState(activePage);
  const [locale, setLocale] = useState<Locale>(() => localStorage.getItem('phoenix.lang') === 'en' ? 'en' : 'ru');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [compact, setCompact] = useState(false);
  const [menu, toggleMenu] = useState(false);
  const [chosen, choose] = useState('normal:1');
  const [reportId, setReport] = useState('');
  const [algorithm, setAlgorithm] = useState<Algorithm>('edd');
  const [adaptive, setAdaptive] = useState(true);
  const [execution, setExecution] = useState<'idealized' | 'operational'>('idealized');
  const [phoenixAlgorithm, setPhoenixAlgorithm] = useState<'cp_sat' | 'hybrid'>('cp_sat');
  const [engineer, setEngineer] = useState(() => localStorage.getItem('phoenix.view') === 'engineer');
  const [loadedScenario, setLoadedScenario] = useState<Scenario>();
  const live = useSimulation();
  const client = useQueryClient();
  const scenarioList = useQuery({ queryKey: ['scenarios'], queryFn: () => request<ScenarioRow[]>('/scenarios') });
  const key = (row: ScenarioRow) => row.id + ':' + row.version;
  const selected = scenarioList.data?.find(row => key(row) === chosen);
  const scenario = useQuery({ queryKey: ['scenario', chosen], enabled: !!selected,
    queryFn: () => request<Scenario>('/scenarios/' + selected!.id + '?version=' + selected!.version) });
  const report = useMutation({ mutationFn: (id: string) => request<Report>('/simulations/' + id + '/report', 'POST'),
    onSuccess: async data => { setReport(data.id); await client.invalidateQueries({ queryKey: ['reports'] }); location.hash = 'reports'; } });
  const load = async () => {
    if (!selected || !scenario.data) return;
    const input = scenario.data;
    try {
      if (live.state?.running) await live.control.mutateAsync({ action: 'pause' });
      await live.creation.mutateAsync({ id: selected.id, version: selected.version, algorithm, adaptive, execution, phoenixAlgorithm });
      setLoadedScenario(input);
    } catch {
      // React Query exposes the failure for rendering.
    }
  };
  useEffect(() => {
    const read = () => { setPage(activePage()); toggleMenu(false); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  useEffect(() => {
    const launchParameters = new URLSearchParams(location.hash.slice(1));
    if (!launchParameters.has('tgWebAppVersion')) return;

    type TelegramWindow = Window & { Telegram?: { WebApp?: { ready(): void; expand(): void } } };
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.async = true;
    script.onload = () => {
      const webApp = (window as TelegramWindow).Telegram?.WebApp;
      webApp?.ready();
      webApp?.expand();
    };
    document.head.append(script);
    return () => { script.remove(); };
  }, []);
  useEffect(() => { applyTheme(theme); localStorage.setItem('phoenix.warm-theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('phoenix.view', engineer ? 'engineer' : 'executive'); }, [engineer]);
  useEffect(() => { document.documentElement.lang = locale; localStorage.setItem('phoenix.lang', locale); }, [locale]);
  const title = (name: Page) => labels[name][locale === 'ru' ? 0 : 1];
  const finished = !!live.state && live.state.time >= live.state.horizon;
  useEffect(() => {
    if (finished && live.state) void client.invalidateQueries({ queryKey: ['reports'] });
  }, [finished, live.state?.id, client]);
  const loadState = live.state;

  return <Language.Provider value={locale}><div className={['shell', page === 'demo' && 'demonstration', !engineer && 'executive', compact && 'nav-compact'].filter(Boolean).join(' ')}>
    <a className="skip-link" href="#workspace" onClick={event => { event.preventDefault(); document.getElementById('workspace')?.focus(); }}>{pair(locale, 'К содержимому', 'Skip to content')}</a>
    {menu && <button type="button" className="nav-overlay" aria-label={pair(locale, 'Закрыть меню', 'Close menu')} onClick={() => toggleMenu(false)} />}
    <aside className={'sidebar ' + (menu ? 'open' : '')} aria-label={pair(locale, 'Навигация', 'Navigation')}>
      <a className="brand" href="#overview"><span className="brand-mark"><img src={icon} alt="" /></span><span className="brand-text">PHOENIX<small>WARM INTELLIGENCE</small></span></a>
      <nav aria-label={pair(locale, 'Основные разделы', 'Main navigation')}>
        {groups.map(([ru, en, items]) => <div className="nav-group" key={en}>
          <span className="nav-label">{pair(locale, ru, en)}</span>
          {items.map(({ id, icon: Icon }) => <a key={id} href={'#' + id} aria-label={title(id)} title={title(id)} aria-current={page === id ? 'page' : undefined} className={page === id ? 'current' : ''}>
            <Icon size={17} /><span>{title(id)}</span></a>)}
        </div>)}
      </nav>
      <a className="presentation-link" href="/presentation/" title={pair(locale, 'Презентация', 'Presentation')} aria-label={pair(locale, 'Презентация', 'Presentation')}><Presentation size={17} /><span>{pair(locale, 'Презентация', 'Presentation')}</span></a>
      <p className="project-credit">{pair(locale, 'Конкурсный проект для SAFIA', 'Competition prototype for SAFIA')}</p>
    </aside>
    <main id="workspace" tabIndex={-1}>
      <div className="topbar">
        <div className="breadcrumbs">
          <Button className="mobile-menu" onClick={() => toggleMenu(value => !value)} aria-label={pair(locale, 'Меню', 'Menu')} aria-expanded={menu}><Menu size={18} /></Button>
          <Button className="nav-toggle" onClick={() => setCompact(value => !value)} aria-label={pair(locale, 'Свернуть или развернуть навигацию', 'Toggle navigation')} aria-expanded={!compact}>{compact ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</Button>
          <strong>{title(page)}</strong>
          {livePages.has(page) && (loadedScenario || scenario.data) && <span className="active-scenario">{loadedScenario?.name ?? scenario.data?.name}</span>}
        </div>
        <div className="top-status"><Button onClick={() => setEngineer(!engineer)} aria-pressed={engineer}>
          {engineer ? pair(locale, 'Инженерный режим', 'Engineer mode') : pair(locale, 'Бизнес-режим', 'Executive mode')}</Button><span className={'connection ' + (live.online ? 'connected' : '')}><i />{live.online ? 'WebSocket' : 'API'}</span>
          {(loadState?.synthetic ?? selected?.synthetic) && <span className="synthetic">{pair(locale, 'Синтетические данные', 'Synthetic data')}</span>}</div>
      </div>
      <div className="workspace">
        {presentationReturn && <a className="return-presentation" href="/presentation/#main-7">← {pair(locale, 'Вернуться к презентации', 'Return to presentation')}</a>}
        <div className="page-header"><div><h1>{title(page)}</h1>
          {livePages.has(page) && (loadedScenario || scenario.data) && <p>{loadedScenario?.name ?? scenario.data?.name}</p>}
        </div>{loadState && engineer && <Status value={loadState.phoenix.plan.status} />}</div>
        {page === 'overview' && !loadState && <section className="welcome">
          <div><span className="welcome-label">{pair(locale, 'Производственная диспетчерская', 'Production control room')}</span>
            <h2>{pair(locale, 'Добро пожаловать в PHOENIX', 'Welcome to PHOENIX')}</h2>
            <p>{pair(locale, 'Увидьте, как кондитерская смена сохраняет темп при отказе оборудования.', 'See how a bakery shift adapts to an equipment failure.')}</p>
            <div className="toolbar"><Button variant="primary" asChild><a href="#demo">{pair(locale, 'Посмотреть демо', 'See the demo')} <ArrowUpRight size={16} /></a></Button>
              <Button asChild><a href="#scenarios">{pair(locale, 'Создать сценарий', 'Create a scenario')}</a></Button></div></div>
          <img src={cover} alt={pair(locale, 'Схематичная изометрическая кондитерская фабрика', 'Conceptual isometric bakery factory')} />
        </section>}
        {scenarioPages.has(page) && <div className="toolbar selection">
          <label>{pair(locale, 'Сценарий', 'Scenario')}<span className="select-wrap"><select aria-label={pair(locale, 'Выбрать сценарий', 'Select scenario')} value={chosen} onChange={event => choose(event.target.value)}>
            {scenarioList.data?.map(row => <option key={key(row)} value={key(row)}>{row.name}{row.preset ? '' : ' · v' + row.version}</option>)}
          </select><ChevronDown size={14} /></span></label>
          {livePages.has(page) && <>
            <details className="planning-options"><summary>{pair(locale, 'Параметры расчёта', 'Planning settings')}</summary><div className="toolbar">
              <label>Baseline<select aria-label="Baseline" value={algorithm} onChange={event => setAlgorithm(event.target.value as Algorithm)}>
                {['fifo', 'spt', 'edd', 'wspt', 'critical_ratio', 'greedy'].map(item => <option key={item} value={item}>{item.toUpperCase()}</option>)}
              </select></label>
              <label className="inline"><input type="checkbox" checked={adaptive} onChange={event => setAdaptive(event.target.checked)} />{pair(locale, 'Адаптивный baseline', 'Adaptive baseline')}</label>
              <label>Phoenix<select value={phoenixAlgorithm} onChange={event => setPhoenixAlgorithm(event.target.value as 'cp_sat' | 'hybrid')}><option value="cp_sat">CP-SAT</option><option value="hybrid">Hybrid</option></select></label>
              <label>{pair(locale, 'Задержка решения', 'Decision latency')}<select value={execution} onChange={event => setExecution(event.target.value as 'idealized' | 'operational')}><option value="idealized">{pair(locale, 'Идеализированная', 'Idealized')}</option><option value="operational">{pair(locale, 'Операционная', 'Operational')}</option></select></label>
            </div></details>
            <Button variant={loadState ? 'subtle' : 'primary'} onClick={() => void load()} disabled={!scenario.data || live.creation.isPending}>
              <Factory size={17} />{live.creation.isPending ? pair(locale, 'Расчёт фабрики…', 'Planning factory…') : pair(locale, 'Загрузить фабрику', 'Load factory')}
            </Button>
          </>}
          {loadState && livePages.has(page) && <span className="muted mono">{loadState.running ? pair(locale, 'Симуляция запущена', 'Simulation running') : finished ? pair(locale, 'Смена завершена', 'Shift ended') : pair(locale, 'Симуляция на паузе', 'Simulation paused')}</span>}
        </div>}
        <ErrorBox error={scenarioList.error || scenario.error || live.creation.error || report.error} />
        {(livePages.has(page) || (page === 'products' && loadState)) && <LivePage page={page} live={live} scenario={loadedScenario} engineer={engineer} saveReport={() => loadState && report.mutate(loadState.id)} />}
        <Suspense fallback={<Empty>{pair(locale, 'Загрузка раздела…', 'Loading section…')}</Empty>}>
        {['scenarios', 'products', 'equipment', 'workforce'].includes(page) && <Builder mode={page} initial={scenario.data} row={selected} onSave={row => choose(key(row))} />}
        {page === 'diagnostics' && <DiagnosticsPanel row={selected} simulationId={finished && loadedScenario?.name === scenario.data?.name ? loadState?.id : undefined} />}
        {page === 'lab' && <Lab scenario={scenario.data} row={selected} />}
        {page === 'benchmark' && <Bench scenarios={scenarioList.data} />}
        {page === 'reports' && <Reports selected={reportId} select={setReport} />}
        {page === 'impact' && <Business selected={reportId} select={setReport} />}
        {page === 'model' && <MathPage />}
        </Suspense>
        {page === 'settings' && <Panel title={pair(locale, 'Отображение', 'Appearance')}><div className="toolbar">
          <label>{pair(locale, 'Тема', 'Theme')}<select value={theme} onChange={event => setTheme(event.target.value as Theme)}><option value="light">{pair(locale, 'Светлая', 'Light')}</option><option value="dark">{pair(locale, 'Тёмная', 'Dark')}</option></select></label>
          <label>{pair(locale, 'Язык интерфейса', 'Language')}<select value={locale} onChange={event => setLocale(event.target.value as Locale)}><option value="ru">Русский</option><option value="en">English</option></select></label>
          <Button asChild><a href="/docs" target="_blank" rel="noreferrer">OpenAPI</a></Button>
        </div></Panel>}
        {scenarioList.isPending && <Empty>{pair(locale, 'Загрузка сценариев…', 'Loading scenarios…')}</Empty>}
      </div>
    </main>
  </div></Language.Provider>;
}

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={query}><Phoenix /></QueryClientProvider>);
