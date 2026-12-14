export const BRAND_LOGO_VERSION = 'v=2';

export const BRAND_LOGO_DARK_SRC = `/images/brand/masdika-logo-dark-mode-new.svg?${BRAND_LOGO_VERSION}`;
export const BRAND_LOGO_LIGHT_SRC = `/images/brand/masdika-logo-light-mode-new.svg?${BRAND_LOGO_VERSION}`;

export function getBrandLogoSrc(isDark: boolean): string {
  return isDark ? BRAND_LOGO_DARK_SRC : BRAND_LOGO_LIGHT_SRC;
}
