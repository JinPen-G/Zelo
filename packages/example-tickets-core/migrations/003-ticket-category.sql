-- 工单公开扩展示例：新字段只属于本 Core。旧业务/批准/收据正文保持原字节。
ALTER TABLE example_tickets ADD COLUMN category VARCHAR(32) NULL;
