import { render } from "@solidjs/web";
import { Root } from "./main.solid";

// Loaded only after unlock. The gate disposes this root on lock or logout.
export function mountDashboard(host: HTMLElement, logout: () => Promise<void>) {
  return render(() => Root({ logout }), host);
}
