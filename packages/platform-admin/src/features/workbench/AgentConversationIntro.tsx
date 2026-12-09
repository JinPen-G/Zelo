/** Shared conversation start view. Actions come from the current capability or a declared demo. */
import type { ComponentProps } from "react";
import { useNavigate } from "react-router-dom";
import { useLocale } from "../../app/locale";
import { AnimatedIcon, Button } from "../../components/ui";
import { RightOutlined, SearchOutlined } from "../../components/ui/icons";

export interface AgentConversationAction {
  id: string;
  title: string;
  description?: string;
  icon?: ComponentProps<typeof AnimatedIcon>["name"];
  disabled?: boolean;
  onSelect(): void;
}

export function AgentConversationIntro({ title, description, actions = [] }: {
  title: string; description?: string; actions?: readonly AgentConversationAction[];
}) {
  return <div className="agent-conversation-intro">
    <header>
      <span className="agent-conversation-mark" aria-hidden="true"><AnimatedIcon name="ai" /></span>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
    </header>
    {actions.length > 0 && <ul className="agent-conversation-actions" data-single={actions.length === 1 || undefined}>
      {actions.map(action => <li key={action.id}>
        <Button className="agent-conversation-action" type="text" disabled={action.disabled} onClick={action.onSelect}>
          <span className="agent-conversation-action-icon" aria-hidden="true"><AnimatedIcon name={action.icon ?? "ai"} /></span>
          <span className="agent-conversation-action-copy"><strong>{action.title}</strong>
            {action.description && <span>{action.description}</span>}
          </span>
          <RightOutlined size={14} aria-hidden="true" />
        </Button>
      </li>)}
    </ul>}
  </div>;
}

/** Reopen the original, permission-scoped business search. It does not attach results to a task. */
export function AgentConversationSearch() {
  const navigate = useNavigate(), { locale } = useLocale();
  return <Button type="text" size="small" className="agent-conversation-search" icon={<SearchOutlined size={15} />}
    onClick={() => navigate("/work?view=search")}>
    {locale === "en-US" ? "Search your workspace" : "搜索业务空间"}
  </Button>;
}
