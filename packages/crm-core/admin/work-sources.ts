/** 共享搜索调用CRM原客户查询，不扩大成员/负责人范围，也不根据名字连接其他Core对象。 */
import type { CoreWorkSource } from "@rental-os/platform-admin/core";
import { CRM_CORE_ID, CrmCustomerPageSchema } from "@rental-os/crm-core/contracts";

export function createCrmWorkSources(): readonly CoreWorkSource[] {
  return [{ id: "customers", coreId: CRM_CORE_ID, pageId: "customers", kind: "search",
    label: { default: "客户", translations: { "en-US": "Customers" } },
    reads: [{ path: "/customers/query", method: "post" }],
    load: async ({ request, signal, query, offset, limit }) => {
      const result = CrmCustomerPageSchema.parse(await request("/customers/query", {
        method: "post", data: { search: query, offset, limit }, signal
      }));
      return { items: result.rows.map(item => ({ id: item.id, title: item.name,
        description: [item.region, item.industry].filter(Boolean).join(" · ") || undefined,
        to: { coreId: CRM_CORE_ID, pageId: "customer-detail", params: { customerId: item.id } } })), hasMore: offset + limit < result.total };
    }
  }];
}
