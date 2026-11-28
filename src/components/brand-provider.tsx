"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import {
  DEFAULT_BRAND_CONFIG,
  getContrastingTextColor,
  getFontCssVar,
  type BrandConfig,
} from "@/lib/brand";

const BrandContext = createContext<BrandConfig>(DEFAULT_BRAND_CONFIG);

export function useBrand(): BrandConfig {
  return useContext(BrandContext);
}

export function BrandProvider({
  brand,
  children,
}: {
  brand: BrandConfig;
  children: ReactNode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--brand-primary", brand.primaryColor);
    root.style.setProperty(
      "--brand-primary-foreground",
      getContrastingTextColor(brand.primaryColor)
    );
    root.style.setProperty("--brand-secondary", brand.secondaryColor);
    root.style.setProperty(
      "--brand-secondary-foreground",
      getContrastingTextColor(brand.secondaryColor)
    );
    root.style.setProperty("--brand-accent", brand.accentColor);
    root.style.setProperty("--brand-font-family", getFontCssVar(brand.typographyFont));
  }, [brand]);

  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}
