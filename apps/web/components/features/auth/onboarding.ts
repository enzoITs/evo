import { useUI } from "@/lib/store/ui";

/** Conta nova: tour e checklist zerados (o teste grátis vem do banco, não daqui). */
export function resetOnboarding() {
  useUI.getState().set({
    checklistCollapsed: false,
    checklistHidden: false,
    tourDone: false,
    tourOpen: true,
    dismissedTips: [],
    dismissedAlerts: [],
  });
}
