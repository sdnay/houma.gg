import { z } from "zod";

import { organizationParamsSchema } from "../organizations/schemas";

export { organizationParamsSchema as proMatchOrganizationParamsSchema };

export const proMatchQuerySchema = z.object({
  view: z.enum(["club", "live", "global"]).default("club"),
  region: z.enum(["EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(60),
}).strict();

export type ProMatchQuery = z.infer<typeof proMatchQuerySchema>;
