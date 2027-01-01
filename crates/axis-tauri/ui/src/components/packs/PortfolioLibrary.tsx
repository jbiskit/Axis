import { useHashRoute } from "../../hooks/useHashRoute";
import { hrefWithParam, navigate } from "../../lib/route";
import { portfolioPath } from "../TenantPortfolio";
import { PolicyPacksWorkbench } from "../IntuneWorkspace";
import { PacksKitsView } from "../PacksKitsView";
import { PacksLibrary } from "./PacksLibrary";

export function PortfolioLibrary() {
  const { pathname, search } = useHashRoute();
  const library = portfolioPath("Pack library");
  const source = search.get("items");
  if (search.has("kits")) return <PacksKitsView portfolio preferredSourceId={search.get("kits")}
    onBack={() => navigate(hrefWithParam(pathname, search, "kits", null))} />;
  if (source !== null) return <PolicyPacksWorkbench signedIn={false} organizationName={null}
    expandedSource={source} libraryHref={library} selectedId={search.get("check")}
    onSelect={id => navigate(hrefWithParam(pathname, search, "check", id))}
    onManageKits={id => navigate(pathname + "?" + search.toString() + "&kits=" + encodeURIComponent(id ?? ""))} />;
  return <>
    <button type="button" className="axis-link packs-back" onClick={() => navigate(portfolioPath("Policy packs"))}>← Policy packs</button>
    <PacksLibrary portfolioHref={library} signedIn={false} organizationName={null} />
  </>;
}
