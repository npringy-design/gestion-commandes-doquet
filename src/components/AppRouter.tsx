import React, { Suspense, lazy } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { canAccessAdminDashboard, canAccessDailyForecast, canAccessRatiosPage, canAccessStatsPage, canAccessSupplierSettings, canAccessUserManagement } from '../lib/permissions';
import type { View } from '../constants';
import type { AppState } from '../hooks/useAppState';
import AppNavTile from './AppNavTile';
import { CLOUD_LOADING_MESSAGE, isCloudLoadingGateActive } from './cloudLoadingGateModel';
import { getPhoneLockTitle, isPhoneWidth, PHONE_LOCK_MEDIA_QUERY } from '../utils/phoneLock';

import HomePage from '../pages/HomePage';
import SuppliersPage from '../pages/SuppliersPage';

const AdminDashboard = lazy(() => import('../pages/AdminDashboard'));
const CostAnalysisPage = lazy(() => import('../pages/CostAnalysisPage'));
const StatsPage = lazy(() => import('../pages/StatsPage'));
const DailyForecastPage = lazy(() => import('../pages/DailyForecastPage'));
const SupplierSettingsPage = lazy(() => import('../pages/SupplierSettingsPage'));
const SupplierOrderPage = lazy(() => import('../pages/SupplierOrderPage'));
const RatiosPage = lazy(() => import('../pages/RatiosPage'));
const UserManagementPage = lazy(() => import('../pages/UserManagementPage'));
const PrepSheetPage = lazy(() => import('../pages/PrepSheetPage'));
const PrepRatiosPage = lazy(() => import('../pages/PrepRatiosPage'));
const TakeRatePage = lazy(() => import('../pages/TakeRatePage'));
const TakeRateAnalysisPage = lazy(() => import('../pages/TakeRateAnalysisPage'));
const ProductMixPage = lazy(() => import('../pages/ProductMixPage'));
const OrderTemplatePage = lazy(() => import('../pages/OrderTemplatePage'));
const TutorialsPage = lazy(() => import('../pages/TutorialsPage'));

type ScrollSyncSource = 'main' | 'bottom';

interface AppRouterProps {
  state: AppState;
  ratiosScrollRef: React.RefObject<HTMLDivElement | null>;
  ratiosBottomScrollRef: React.RefObject<HTMLDivElement | null>;
  ratiosScrollWidth: number;
  syncRatiosScroll: (source: ScrollSyncSource) => void;
}

const PageLoader: React.FC<{ label?: string }> = ({ label = 'Chargement…' }) => (
  <div className="min-h-screen bg-[#1a0f0a] flex items-center justify-center p-6">
    <div className="bg-white rounded-3xl px-6 py-5 shadow-2xl border border-slate-200 text-center">
      <div className="text-sm font-black uppercase tracking-[0.25em] text-slate-500">Application</div>
      <div className="mt-2 text-base font-extrabold text-slate-800">{label}</div>
    </div>
  </div>
);

const AppRouter: React.FC<AppRouterProps> = ({
  state,
  ratiosScrollRef,
  ratiosBottomScrollRef,
  ratiosScrollWidth,
  syncRatiosScroll,
}) => {
  const { view, setView } = state;
  const { activeSiteId, profile } = useAuth();
  const isAuBureauTheme = activeSiteId === 'au_bureau_montevrain';

  const [isMobile, setIsMobile] = React.useState(isPhoneWidth);
  React.useEffect(() => {
    const check = () => setIsMobile(window.matchMedia(PHONE_LOCK_MEDIA_QUERY).matches);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const SupplierViews: View[] = (Object.values(state.supplierConfigs) as import('../types').SupplierConfig[])
    .filter((config) => !config.isArchived)
    .map((config) => config.id as View);

  // Saisie impossible tant que le chargement cloud n'est pas terminé (toutes les pages qui écrivent).
  const cloudLoadingGate = isCloudLoadingGateActive(String(view), state.supabaseLoaded);

  const renderWithShell = (node: React.ReactNode) => (
    <div className={isAuBureauTheme ? 'au-bureau-theme' : undefined}>
      {isAuBureauTheme ? (
        <style>{`
          .au-bureau-theme {
            background: #EAF8FA;
            color: #111827;
          }

          .au-bureau-theme [class*="bg-[radial-gradient"][class*="#FFF7EA"],
          .au-bureau-theme [class*="bg-[linear-gradient(180deg,#FFF1D9"],
          .au-bureau-theme [class*="bg-[linear-gradient(180deg,#FFF4C9"],
          .au-bureau-theme [class*="bg-[#F8DEA3]"],
          .au-bureau-theme [class*="bg-[#FCEEB5]"] {
            background: linear-gradient(180deg, #F4FBFC 0%, #EAF8FA 55%, #DDF5F8 100%) !important;
          }

          .au-bureau-theme [class*="bg-[linear-gradient"][class*="#3A2116"],
          .au-bureau-theme [class*="bg-[linear-gradient"][class*="#4A2217"],
          .au-bureau-theme [class*="bg-[linear-gradient"][class*="#69331F"],
          .au-bureau-theme [class*="bg-[linear-gradient"][class*="#7B3A1E"],
          .au-bureau-theme [class*="bg-[linear-gradient"][class*="#A85F2A"],
          .au-bureau-theme [class*="from-[#3A2116]"],
          .au-bureau-theme [class*="via-[#69331F]"],
          .au-bureau-theme [class*="to-[#A85F2A]"] {
            background: linear-gradient(135deg, #062933 0%, #083D49 58%, #0E6572 100%) !important;
            border-color: #0E6572 !important;
            color: #F4FBFC !important;
          }

          .au-bureau-theme [class*="bg-[#3A2116]"],
          .au-bureau-theme [class*="bg-[#4A2217]"],
          .au-bureau-theme [class*="bg-[#4A2819]"],
          .au-bureau-theme [class*="bg-[#5A2819]"],
          .au-bureau-theme [class*="bg-[#2F1D14]"],
          .au-bureau-theme [class*="bg-[#2C1A10]"] {
            background-color: #063F4A !important;
            border-color: #0E6572 !important;
            color: #F4FBFC !important;
          }

          .au-bureau-theme [class*="bg-[#FFF7EA]"],
          .au-bureau-theme [class*="bg-[#FFF7E2]"],
          .au-bureau-theme [class*="bg-[#FFF8EF]"],
          .au-bureau-theme [class*="bg-[#FFF9F1]"],
          .au-bureau-theme [class*="bg-[#FFFDF8]"],
          .au-bureau-theme [class*="bg-[#FFFDF9]"],
          .au-bureau-theme [class*="bg-[#FCF4EB]"],
          .au-bureau-theme [class*="bg-[#FFF9F2]"],
          .au-bureau-theme [class*="bg-[#FBF0D8]"],
          .au-bureau-theme [class*="bg-[#FBF2DC]"],
          .au-bureau-theme [class*="bg-[#F4E8D8]"],
          .au-bureau-theme [class*="bg-[#F4ECDD]"],
          .au-bureau-theme [class*="bg-[#FFF1EA]"],
          .au-bureau-theme [class*="bg-[#FFF6DE]"],
          .au-bureau-theme [class*="bg-[#FFF4D9]"],
          .au-bureau-theme [class*="bg-[#FFF0CC]"],
          .au-bureau-theme [class*="bg-orange-50"],
          .au-bureau-theme [class*="bg-stone-50"],
          .au-bureau-theme [class*="bg-amber-50"] {
            background-color: #F4FBFC !important;
          }

          .au-bureau-theme [class*="bg-[#F3DDC0]"],
          .au-bureau-theme [class*="bg-[#F2DDC0]"],
          .au-bureau-theme [class*="bg-[#EBD7B8]"],
          .au-bureau-theme [class*="bg-[#E9D9C4]"],
          .au-bureau-theme [class*="bg-[#FFE8A8]"],
          .au-bureau-theme [class*="bg-[#FFF1C9]"],
          .au-bureau-theme [class*="bg-[#FFEABF]"],
          .au-bureau-theme [class*="bg-[#F7E0AD]"],
          .au-bureau-theme [class*="bg-[#F2D59E]"],
          .au-bureau-theme [class*="bg-amber-100"],
          .au-bureau-theme [class*="bg-yellow-50"],
          .au-bureau-theme [class*="bg-yellow-100"],
          .au-bureau-theme [class*="bg-orange-100"],
          .au-bureau-theme [class*="bg-stone-100"] {
            background-color: #DDF5F8 !important;
          }

          .au-bureau-theme [class*="bg-[#C86F24]"],
          .au-bureau-theme [class*="bg-[#A85F2A]"],
          .au-bureau-theme [class*="bg-[#A93E2A]"],
          .au-bureau-theme [class*="bg-[#F7B24A]"],
          .au-bureau-theme [class*="bg-[#FDBA74]"],
          .au-bureau-theme [class*="bg-amber-500"],
          .au-bureau-theme [class*="bg-amber-600"],
          .au-bureau-theme [class*="bg-orange-400"],
          .au-bureau-theme [class*="bg-orange-500"],
          .au-bureau-theme [class*="bg-yellow-400"] {
            background-color: #0891B2 !important;
          }

          .au-bureau-theme [class*="border-[#D8AE77]"],
          .au-bureau-theme [class*="border-[#D8A96E]"],
          .au-bureau-theme [class*="border-[#D7B79B]"],
          .au-bureau-theme [class*="border-[#D0B08D]"],
          .au-bureau-theme [class*="border-[#D8B39E]"],
          .au-bureau-theme [class*="border-[#E2BE7F]"],
          .au-bureau-theme [class*="border-[#E7C990]"],
          .au-bureau-theme [class*="border-[#E2C39B]"],
          .au-bureau-theme [class*="border-[#E5C27A]"],
          .au-bureau-theme [class*="border-[#E5C89D]"],
          .au-bureau-theme [class*="border-[#E8D8C8]"],
          .au-bureau-theme [class*="border-[#EBC28A]"],
          .au-bureau-theme [class*="border-[#E0CCBA]"],
          .au-bureau-theme [class*="border-[#EBC28A]"],
          .au-bureau-theme [class*="border-amber-"],
          .au-bureau-theme [class*="border-orange-"],
          .au-bureau-theme [class*="border-yellow-"] {
            border-color: #A7DEE5 !important;
          }

          .au-bureau-theme [class*="border-[#3A2116"],
          .au-bureau-theme [class*="border-[#4A2217"],
          .au-bureau-theme [class*="border-[#4A2819"],
          .au-bureau-theme [class*="border-[#5A2819"],
          .au-bureau-theme [class*="border-[#69331F"],
          .au-bureau-theme [class*="border-[#7B3A1E"],
          .au-bureau-theme [class*="border-[#8B431C"],
          .au-bureau-theme [class*="border-[#A85F2A"],
          .au-bureau-theme [class*="border-[#C86F24"] {
            border-color: #0E6572 !important;
          }

          .au-bureau-theme [class*="text-[#7A5A22]"],
          .au-bureau-theme [class*="text-[#8A6418]"],
          .au-bureau-theme [class*="text-[#A97718]"],
          .au-bureau-theme [class*="text-[#B38A3A]"],
          .au-bureau-theme [class*="text-[#C59A44]"],
          .au-bureau-theme [class*="text-[#8A5A2F]"],
          .au-bureau-theme [class*="text-[#8B5A35]"],
          .au-bureau-theme [class*="text-[#8B6B54]"],
          .au-bureau-theme [class*="text-[#8B431C]"],
          .au-bureau-theme [class*="text-[#6A432D]"],
          .au-bureau-theme [class*="text-[#6F4B10]"],
          .au-bureau-theme [class*="text-[#554B42]"],
          .au-bureau-theme [class*="text-[#A85F2A]"],
          .au-bureau-theme [class*="text-[#71402D]"],
          .au-bureau-theme [class*="text-[#7A5A22]"],
          .au-bureau-theme [class*="text-[#9A6A13]"],
          .au-bureau-theme [class*="text-[#263A1D]"],
          .au-bureau-theme [class*="text-[#6E2F1E]"],
          .au-bureau-theme [class*="text-[#6A3A17]"],
          .au-bureau-theme [class*="text-[#B5412D]"],
          .au-bureau-theme [class*="text-orange-"],
          .au-bureau-theme [class*="text-yellow-"],
          .au-bureau-theme [class*="text-stone-"],
          .au-bureau-theme [class*="text-amber-"] {
            color: #111827 !important;
          }

          .au-bureau-theme input,
          .au-bureau-theme select,
          .au-bureau-theme textarea {
            border-color: #A7DEE5 !important;
          }

          .au-bureau-theme input,
          .au-bureau-theme select,
          .au-bureau-theme textarea,
          .au-bureau-theme table {
            color: #111827;
          }

          .au-bureau-theme .recharts-cartesian-grid line {
            stroke: #C5EDF2 !important;
          }

          .au-bureau-theme .recharts-reference-line line {
            stroke: #0E7490 !important;
          }

          .au-bureau-theme .recharts-bar-rectangle path,
          .au-bureau-theme .recharts-area-area,
          .au-bureau-theme .recharts-area-curve {
            fill: #0891B2 !important;
            stroke: #0E7490 !important;
          }
        `}</style>
      ) : null}
      {cloudLoadingGate && (
        <div
          role="status"
          className="pointer-events-none fixed left-1/2 top-3 z-[300] -translate-x-1/2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-black text-amber-900 shadow-lg"
        >
          {CLOUD_LOADING_MESSAGE}
        </div>
      )}
      {/* Même élément avant et après le chargement : la page n'est jamais remontée. */}
      <div inert={cloudLoadingGate || undefined} aria-busy={cloudLoadingGate || undefined}>
        {node}
      </div>
    </div>
  );

  const renderLazyPage = (node: React.ReactNode, label?: string) =>
    renderWithShell(<Suspense fallback={<PageLoader label={label} />}>{node}</Suspense>);

  const AccessDenied: React.FC<{ title?: string; message?: string }> = ({
    title = 'Accès refusé',
    message = 'Cette section est réservée aux administrateurs actifs.',
  }) => (
    <div className="min-h-screen bg-[#1a0f0a] flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md bg-white rounded-3xl p-6 shadow-2xl border-4 border-red-600">
        <h2 className="text-2xl font-black uppercase tracking-tight text-slate-800 mb-2">{title}</h2>
        <p className="text-slate-600 text-sm font-semibold">{message}</p>
        <AppNavTile
          onClick={() => setView('home')}
          eyebrow="Retour"
          icon="home"
          tone="gold"
          size="md"
          className="mt-5 w-full"
        >
          Accueil
        </AppNavTile>
      </div>
    </div>
  );
  const MobileBlocked: React.FC<{ title: string }> = ({ title }) => (
    <div className="min-h-screen bg-[#1a0f0a] flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md bg-white rounded-3xl p-6 shadow-2xl border-4 border-red-600">
        <h2 className="text-2xl font-black uppercase tracking-tight text-slate-800 mb-2">{title}</h2>
        <p className="text-slate-600 text-sm font-semibold">
          Cette section est volontairement désactivée sur téléphone pour éviter les réglages accidentels.
          Utilise un PC pour modifier les paramètres.
        </p>
        <AppNavTile
          onClick={() => setView('home')}
          eyebrow="Retour"
          icon="home"
          tone="gold"
          size="md"
          className="mt-5 w-full"
        >
          Accueil
        </AppNavTile>
      </div>
    </div>
  );

  // Un seul verrou pour Paramètres et les pages qui en dépendent (y compris au rechargement).
  const phoneLockTitle = getPhoneLockTitle(view);
  if (isMobile && phoneLockTitle) return renderWithShell(<MobileBlocked title={phoneLockTitle} />);

  if (view === 'home') return renderWithShell(<HomePage setView={setView} />);

  if (view === 'admin_dashboard') {
    if (!canAccessAdminDashboard(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(<AdminDashboard setView={setView} profile={profile} />, 'Chargement du tableau de bord…');
  }

  if (view === 'cost_analysis') {
    return renderLazyPage(
      <CostAnalysisPage
        setView={setView}
        detailedInventory={state.detailedInventory}
        covers={state.covers}
        costMatterByMonth={state.costMatterByMonth}
        salesHtByMonth={state.salesHtByMonth}
      />,
      'Chargement de l’analyse CM…'
    );
  }

  if (view === 'stats') {
    if (!canAccessStatsPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <StatsPage
        setView={setView}
        covers={state.covers}
        setCovers={state.setCovers}
        limonadeCoversRealized={state.limonadeCoversRealized}
        setLimonadeCoversRealized={state.setLimonadeCoversRealized}
        salesHtByMonth={state.salesHtByMonth}
        setSalesHtByMonth={state.setSalesHtByMonth}
        costMatterByMonth={state.costMatterByMonth}
        setCostMatterByMonth={state.setCostMatterByMonth}
        detailedInventory={state.detailedInventory}
        setDetailedInventory={state.setDetailedInventory}
        inventoryPeriod={state.inventoryPeriod}
        setInventoryPeriod={state.setInventoryPeriod}
        prepImportsByMonth={state.prepImportsByMonth}
        setPrepImportsByMonth={state.setPrepImportsByMonth}
        prepImportPeriod={state.prepImportPeriod}
        setPrepImportPeriod={state.setPrepImportPeriod}
        validatedMonths={state.validatedMonths}
        supplierConfigs={state.supplierConfigs}
        onInventoryImported={(month, csv, replaced) => state.registerInventoryImport(month, csv, replaced)}
        getRatioMonthProtection={state.getRatioMonthProtection}
      />,
      'Chargement des paramètres…'
    );
  }

  if (view === 'order_template') {
    if (!canAccessRatiosPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <OrderTemplatePage
        setView={setView}
        orderTemplateRows={state.orderTemplateRows}
        setOrderTemplateRows={state.setOrderTemplateRows}
        orderTemplatesBySupplier={state.orderTemplatesBySupplier}
        setOrderTemplatesBySupplier={state.setOrderTemplatesBySupplier}
        products={state.products}
        setProducts={state.setProducts}
        updateOrderLineField={state.updateOrderLineField}
        supplierConfigs={state.supplierConfigs}
        openNewRatioProducts={state.openNewRatioProducts}
        supabaseLoaded={state.supabaseLoaded}
        orderLineStates={state.orderLineStates}
        deleteOrderLineForProduct={state.deleteOrderLineForProduct}
      />,
      'Chargement de la trame commande…'
    );
  }

  if (view === 'tutorials') {
    return renderLazyPage(<TutorialsPage setView={setView} />, 'Chargement de l’aide…');
  }

  if (view === 'daily_forecast') {
    if (!canAccessDailyForecast(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <DailyForecastPage
        setView={setView}
        dailyCovers={state.dailyCovers}
        setDailyCovers={state.setDailyCovers}
        limonadeCovers={state.limonadeCovers}
        setLimonadeCovers={state.setLimonadeCovers}
        supplierConfigs={state.supplierConfigs}
      />,
      'Chargement du journalier…'
    );
  }

  if (view === 'prep_sheet') {
    return renderLazyPage(
      <PrepSheetPage
        setView={setView}
        prepItems={state.prepItems}
        dailyCovers={state.dailyCovers}
        covers={state.covers}
        prepImportsByMonth={state.prepImportsByMonth}
        prepSheetStocks={state.prepSheetStocks}
        setPrepSheetStocks={state.setPrepSheetStocks}
      />,
      'Chargement de la feuille de mise en place…'
    );
  }

  if (view === 'prep_ratios') {
    if (!canAccessRatiosPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <PrepRatiosPage
        setView={setView}
        covers={state.covers}
        prepValidatedMonths={state.prepValidatedMonths}
        togglePrepValidateMonth={state.togglePrepValidateMonth}
        prepItems={state.prepItems}
        setPrepItems={state.setPrepItems}
        prepImportsByMonth={state.prepImportsByMonth}
        prepImportTargetMonth={state.prepImportTargetMonth}
      />,
      'Chargement du calcul prod ratio…'
    );
  }

  if (view === 'take_rate') {
    if (!canAccessRatiosPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <TakeRatePage
        setView={setView}
        prepImportsByMonth={state.prepImportsByMonth}
        covers={state.covers}
      />,
      'Chargement du paramétrage taux de prise…'
    );
  }

  if (view === 'take_rate_sheet') {
    if (!canAccessRatiosPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <TakeRateAnalysisPage
        setView={setView}
        prepImportsByMonth={state.prepImportsByMonth}
        covers={state.covers}
        setCovers={canAccessStatsPage(profile) ? state.setCovers : undefined}
        salesHtByMonth={state.salesHtByMonth}
      />,
      'Chargement de la feuille taux de prise…'
    );
  }

  if (view === 'supplier_settings') {
    if (!canAccessSupplierSettings(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <SupplierSettingsPage
        setView={setView}
        configs={state.supplierConfigs}
        setConfigs={state.setSupplierConfigs}
      />,
      'Chargement des fournisseurs…'
    );
  }

  if (view === 'user_management') {
    if (!canAccessUserManagement(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés de gestion utilisateurs." />);
    }

    return renderLazyPage(
      <UserManagementPage setView={setView} />,
      'Chargement des utilisateurs…'
    );
  }

  if (view === 'suppliers') return renderWithShell(<SuppliersPage setView={setView} supplierConfigs={state.supplierConfigs} />);

  if (SupplierViews.includes(view)) {
    return renderLazyPage(<SupplierOrderPage state={state} />, 'Chargement de la commande…');
  }

  if (view === 'ratios') {
    if (!canAccessRatiosPage(profile)) {
      return renderWithShell(<AccessDenied message="Cette section est réservée aux rôles autorisés pour ce module." />);
    }
    return renderLazyPage(
      <RatiosPage
        state={state}
        ratiosScrollRef={ratiosScrollRef}
        ratiosBottomScrollRef={ratiosBottomScrollRef}
        ratiosScrollWidth={ratiosScrollWidth}
        syncRatiosScroll={syncRatiosScroll}
      />,
      'Chargement des ratios…'
    );
  }

  if (view === 'product_mix') {
    return renderLazyPage(
      <ProductMixPage
        setView={setView}
        salesHtByMonth={state.salesHtByMonth}
      />,
      'Chargement du mix produit…'
    );
  }

  return renderWithShell(<HomePage setView={setView} />);
};

export default AppRouter;
