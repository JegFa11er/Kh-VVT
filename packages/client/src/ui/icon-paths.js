/**
 * Compatibility entry point. The icon-path logic (including the Step 6.12
 * Foundry `icons/...` redirect map) lives in `icon-resolver.js`.
 */

export {
  DEFAULT_TYPE_ICONS,
  ICON_PREFIX,
  ICON_THEMES,
  PLACEHOLDER_IMAGE,
  handleIconError,
  resolveIconPath,
} from "./icon-resolver.js";
