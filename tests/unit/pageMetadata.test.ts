import { PICK_METADATA, pageMetadata, pageTitle, SITE_NAME, SWIPE_METADATA } from "@/src/lib/pageMetadata";

describe("page metadata", () => {
  test("a page's own title and description are also its Open Graph ones", () => {
    expect(pageMetadata("A title", "A line under it.")).toEqual({
      title: "A title",
      description: "A line under it.",
      openGraph: { title: "A title", description: "A line under it.", type: "website", siteName: SITE_NAME },
      twitter: { card: "summary" },
    });
  });

  test("the browser tab is named as each page's HTML names it", () => {
    for (const path of ["/swipe", "/swipe/K7P4QX", "/swipe/K7P4QX/"]) expect(pageTitle(path)).toBe(SWIPE_METADATA.title);
    for (const path of ["/pick/K7P4QXM2HN", "/pick"]) expect(pageTitle(path)).toBe(PICK_METADATA.title);
    for (const path of ["/", "/swiper", "/picks", "/movie/603", "/together", "/invite/abc"]) expect(pageTitle(path)).toBe(SITE_NAME);
  });
});
