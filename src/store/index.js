import { apiClient, storage, toasterStore } from "../lib/index.js";
import { AccountStore } from "./accountStore.js";
import { UserStore } from "./userStore.js";

export const accountStore = new AccountStore(apiClient, storage);
export const userStore = new UserStore(apiClient);
export { storage, toasterStore };
export { currentTheme, setTheme, THEMES } from "./themeStore.js";

