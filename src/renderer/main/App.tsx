/**
 * TypeEase AI - Root component.
 */
import { ToastProvider } from "../../shared/ui/Toast";
import { VoiceTyping } from "./voice/VoiceTyping";
import { useAppBootstrap } from "./hooks/useAppBootstrap";
import { MainLayout } from "./layouts/MainLayout";
import { DashboardScreen } from "./screens/dashboard/DashboardScreen";
import { DesignPreviewScreen } from "./screens/design-preview/DesignPreviewScreen";
import { HistoryScreen } from "./screens/history/HistoryScreen";
import { SettingsScreen } from "./screens/settings/SettingsScreen";
import { SelectionDebugScreen } from "./screens/selection-debug/SelectionDebugScreen";
import { useStore } from "./stores/uiStore";

function ActiveScreen() {
  const activeScreen = useStore((s) => s.activeScreen);
  switch (activeScreen) {
    case "history":
      return <HistoryScreen />;
    case "settings":
      return <SettingsScreen />;
    case "selection-debug":
      return import.meta.env.DEV ? <SelectionDebugScreen /> : <DashboardScreen />;
    case "design-preview":
      return import.meta.env.DEV ? <DesignPreviewScreen /> : <DashboardScreen />;
    case "dashboard":
    default:
      return <DashboardScreen />;
  }
}

function App() {
  useAppBootstrap();
  return (
    <ToastProvider>
      <MainLayout>
        <ActiveScreen />
      </MainLayout>
      <VoiceTyping />
    </ToastProvider>
  );
}

export default App;
