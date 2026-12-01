import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import FindBookingPanel from "../components/FindBookingPanel.jsx";
import StaffHeader from "../components/StaffHeader.jsx";

const PAGE_TITLE = "Cashier — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const TABS = [
  { id: "sell", label: "Sell tickets" },
  { id: "find", label: "Find booking" },
];
// Becomes "sell" once walk-in sales (FR-029) exist.
const DEFAULT_TAB = "find";
const TAB_KEYS = { ArrowLeft: -1, ArrowRight: 1 };

function tabId(id) {
  return `cashier-tab-${id}`;
}

function panelId(id) {
  return `cashier-panel-${id}`;
}

// WAI-ARIA tabs with automatic activation; the active tab is ?tab= in the URL, so a reload
// keeps it. Both panels stay mounted, so switching tabs keeps a search and its results.
function CashierPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab = TABS.some((tab) => tab.id === requestedTab)
    ? requestedTab
    : DEFAULT_TAB;
  const tabRefs = useRef({});

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  function selectTab(id) {
    setSearchParams({ tab: id }, { replace: true });
  }

  function handleKeyDown(event) {
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    let next;
    if (event.key in TAB_KEYS)
      next = (index + TAB_KEYS[event.key] + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    else return;
    event.preventDefault();
    selectTab(TABS[next].id);
    tabRefs.current[TABS[next].id].focus();
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <StaffHeader area="cashier" homePath="/cashier" title="Rio Theatres — Cashier" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <h1 className="sr-only">Cashier</h1>
        <div
          role="tablist"
          aria-label="Cashier"
          onKeyDown={handleKeyDown}
          className="flex gap-1 border-b border-rio-gold/30"
        >
          {TABS.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(element) => {
                  tabRefs.current[tab.id] = element;
                }}
                type="button"
                role="tab"
                id={tabId(tab.id)}
                aria-selected={selected}
                aria-controls={panelId(tab.id)}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                className={`-mb-px rounded-t-lg border-b-4 px-4 py-3 font-display text-lg font-bold transition-colors sm:px-6 sm:text-xl ${
                  selected
                    ? "border-rio-gold text-rio-gold"
                    : "border-transparent text-white/75 hover:text-rio-gold-light"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={panelId("sell")}
          aria-labelledby={tabId("sell")}
          tabIndex={0}
          hidden={activeTab !== "sell"}
          className="pt-8"
        >
          <p className="text-white/75">
            Coming soon: selling tickets at the counter.
          </p>
        </div>
        <div
          role="tabpanel"
          id={panelId("find")}
          aria-labelledby={tabId("find")}
          hidden={activeTab !== "find"}
          className="pt-8"
        >
          <FindBookingPanel />
        </div>
      </main>
    </div>
  );
}

export default CashierPage;
