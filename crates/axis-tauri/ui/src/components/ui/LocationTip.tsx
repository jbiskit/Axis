import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "../../styles/ca-viewer.css";

type Location = Record<string, unknown>;

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const regionName = (code: string) => {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
};
const LOOKUP: Record<string, string> = {
  clientIpAddress: "IP address (IPv4 and IPv6)",
  authenticatorAppGps: "GPS coordinates (Authenticator)",
};

function Detail({ location }: { location: Location }) {
  const ranges = Array.isArray(location.ipRanges) ? location.ipRanges.map((range) => String((range as Location).cidrAddress ?? "")) : null;
  const countries = Array.isArray(location.countriesAndRegions) ? location.countriesAndRegions.map((code) => regionName(String(code))) : null;
  return (
    <div className="ca-tip-item">
      <strong>{String(location.displayName ?? location.id ?? "")}</strong>
      {ranges ? (
        <>
          <span className="muted">{location.isTrusted ? "Trusted" : "Not trusted"} · {ranges.length} IP range{ranges.length === 1 ? "" : "s"}</span>
          <ul>{ranges.map((range) => <li key={range}>{range}</li>)}</ul>
        </>
      ) : countries ? (
        <>
          <span className="muted">
            {LOOKUP[String(location.countryLookupMethod)] ?? "IP address"} · {location.includeUnknownCountriesAndRegions ? "Includes" : "Excludes"} unknown countries
          </span>
          <ul>{countries.map((name) => <li key={name}>{name}</li>)}</ul>
        </>
      ) : (
        <span className="muted">No details loaded.</span>
      )}
    </div>
  );
}

/** Hover or focus `children` to see each named location's IP ranges or countries (rows from identity/conditionalAccess/namedLocations). */
export function LocationTip({ locations, children }: { locations: Location[]; children: ReactNode }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  if (!locations.length) return <>{children}</>;
  const open = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setAt({ left: Math.min(rect.left, window.innerWidth - 300), top: rect.bottom });
  };
  return (
    <span
      className="ca-tip-anchor"
      onMouseEnter={(event) => open(event.currentTarget)}
      onMouseLeave={() => setAt(null)}
      onFocus={(event) => open(event.currentTarget)}
      onBlur={() => setAt(null)}
    >
      {children}
      {at
        ? // Portalled: the page's enter animation leaves a transform that would offset a fixed child. React still bubbles hover from it to the anchor.
          createPortal(
            <span className="ca-tip" role="tooltip" style={{ left: at.left, top: at.top }}>
              {locations.map((location) => <Detail key={String(location.id)} location={location} />)}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
