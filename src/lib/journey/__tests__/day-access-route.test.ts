import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { Route } from "@/routes/day.$day";
import * as access from "@/lib/journey/entitlement";
import * as prefs from "@/lib/prefs";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children?: ReactNode }) => children,
  useNavigate: () => vi.fn(),
  useRouter: () => ({ history: { length: 1 } }),
  useRouterState: () => 0,
}));

afterEach(() => vi.restoreAllMocks());

function renderDay(
  day: number | string,
  hydrated: boolean,
  entitlement = access.LOCKED,
  search: ReturnType<typeof Route.useSearch> = {},
) {
  vi.spyOn(Route, "useParams").mockReturnValue({ day: String(day) });
  vi.spyOn(Route, "useSearch").mockReturnValue(search);
  vi.spyOn(access, "useEntitlement").mockReturnValue({ entitlement, hydrated });
  return renderToStaticMarkup(createElement(Route.options.component!));
}

test.each([5, 6, 7, 8, 9, 10])(
  "day %i waits for access before rendering the journey or the boundary",
  (day) => {
    const dayPreferences = vi.spyOn(prefs, "usePrefs");
    const pending = renderDay(day, false);
    expect(pending).not.toContain('data-testid="arrive-purpose"');
    expect(pending).not.toContain('data-testid="boundary-continue"');
    expect(dayPreferences).not.toHaveBeenCalled();

    const locked = renderDay(day, true);
    expect(locked).toContain('data-testid="boundary-continue"');
    expect(locked).not.toContain('data-testid="arrive-purpose"');
    expect(dayPreferences).not.toHaveBeenCalled();

    const unlocked = renderDay(day, true, { unlocked: true, source: "pilot" });
    expect(unlocked).toContain('data-testid="arrive-purpose"');
    expect(unlocked).not.toContain('data-testid="boundary-continue"');
    expect(dayPreferences).toHaveBeenCalled();
  },
);

test.each([1, 2, 3, 4])("free day %i renders before the device unlock is read", (day) => {
  expect(renderDay(day, false)).toContain('data-testid="arrive-purpose"');
});

test.each(["reflection", "close"])(
  "a direct Day 10 link to %s still requires device access and earned progress",
  (screen) => {
    const search = { s: screen };
    const locked = renderDay(10, true, access.LOCKED, search);
    expect(locked).toContain('data-testid="boundary-continue"');
    expect(locked).not.toContain('data-testid="arrive-purpose"');

    const unlocked = renderDay(10, true, { unlocked: true, source: "pilot" }, search);
    expect(unlocked).toContain('data-testid="arrive-purpose"');
    expect(unlocked).not.toContain('data-testid="close-return-home"');
    expect(unlocked).not.toContain(">Your Reflection<");
  },
);

test.each(["0", "1.5", "11", "unknown"])(
  "a link to an unavailable day (%s) offers a route back without opening a day or unlock screen",
  (day) => {
    const dayPreferences = vi.spyOn(prefs, "usePrefs");
    const html = renderDay(day, true, { unlocked: true, source: "pilot" });
    expect(html).toContain("This day isn’t here");
    expect(html).toContain("Back to Your Journey");
    expect(html).not.toContain('data-testid="arrive-purpose"');
    expect(html).not.toContain('data-testid="boundary-continue"');
    expect(dayPreferences).not.toHaveBeenCalled();
  },
);
