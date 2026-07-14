import { describe, expect, it } from "vitest";

import { itemListQuerySchema } from "./schemas";

describe("reference query schemas", () => {
  it("parses explicit false booleans without truthy string coercion", () => {
    expect(itemListQuerySchema.parse({ purchasable: "false" })).toMatchObject({
      locale: "en_US",
      purchasable: false,
      includeInternal: false,
    });
  });
});
