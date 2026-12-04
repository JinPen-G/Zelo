/** API说明与受控路由使用同一schema；信封沿原平台。 */
import { coreOpenApiSchema, CoreOpenApiContributionSchema, type CoreOpenApiContribution } from "@rental-os/core-contracts";
import { MULTIMODAL_HTTP } from "./http";
export function createMultimodalOpenApi(): CoreOpenApiContribution {
  const paths: CoreOpenApiContribution["paths"] = {}, schemas: CoreOpenApiContribution["schemas"] = {};
  const content = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
  for (const [id, route] of Object.entries(MULTIMODAL_HTTP)) {
    const name = `multimodal.${id}`, parameters: unknown[] = [];
    schemas[`${name}.Response`] = { type: "object", required: ["data", "requestId"], properties: {
      data: coreOpenApiSchema(route.response), requestId: { type: "string" } } };
    const operation: Record<string, unknown> = { operationId: name, summary: route.summary, security: [{ bearerAuth: [] }],
      "x-core-permissions": [`multimodal:${route.permission}`], "x-core-audiences": ["operator"],
      "x-core-purpose": route.purpose, "x-core-starts-new-business": route.startsNewBusiness,
      description: "原operator身份、Core授权及绑定后逐对象复权。政府开通不授予企业经营权。写入失应答须按原键读取收据。",
      responses: { 200: { description: "当前受权结果或原收据", content: content(`${name}.Response`) },
        400: { description: "输入无效" }, 401: { description: "原会话无效" }, 403: { description: "授权不足" },
        404: { description: "对象不存在或不可见" }, 409: { description: "修订、状态或操作键冲突" },
        500: { description: "结果未知，核对原收据" } } };
    if ("body" in route) { schemas[`${name}.Request`] = coreOpenApiSchema(route.body);
      operation.requestBody = { required: true, content: content(`${name}.Request`) }; }
    for (const kind of ["params", "query"] as const) {
      const schema = kind === "params" && "params" in route ? route.params : kind === "query" && "query" in route ? route.query : undefined;
      if (!schema) continue;
      const converted = coreOpenApiSchema(schema), required = new Set(converted.required as string[] | undefined);
      for (const [key, value] of Object.entries(converted.properties as Record<string, unknown>))
        parameters.push({ name: key, in: kind === "params" ? "path" : "query", required: kind === "params" || required.has(key), schema: value });
    }
    if (parameters.length) operation.parameters = parameters;
    const path = `/api/cores/multimodal/${route.path.replace(/:([a-zA-Z]+)/g, "{$1}")}`;
    paths[path] ??= {}; paths[path][route.method.toLowerCase()] = operation;
  }
  return CoreOpenApiContributionSchema.parse({ paths, schemas });
}
