/** 共享入口复用原聊天、会话消费者和成果控件，外壳持有导航/草稿/侧窗。
 * 标准能力须有当前目录及准确绑定；演示仍是独立虚构内存回放。 */
import { useEffect, useRef, useState } from 'react';
import { AgentConversationIntro, AgentConversationSearch, AgentWorkspaceContentPortal, AgentWorkspaceNavigationPortal, agentCapabilityPath, useAgentWorkspaceControls, type PlatformAgentChatProps } from "@rental-os/platform-admin/application";
import { useLocale } from "@rental-os/platform-admin/locale";
import { useAgentConversationTaskReadRecorder } from '@rental-os/platform-admin/core';
import { ActionButton, Alert, AnimatedIcon } from '@rental-os/platform-admin/ui';
import { SidebarGroup, SidebarMenu, SidebarMenuItem, SidebarMenuButton, useSidebar } from '@rental-os/platform-admin/source/components/animate-sidebar/runtime/sidebar';
import { Highlight, HighlightItem } from '@animate-ui/react/primitives/effects/highlight';
import { corePageText } from '@rental-os/core-contracts';
import { CoreAiConversationPresetSchema } from '@rental-os/core-contracts/ai';
import { RENTAL_STANDARD_AI_SCENES, type RentalStandardAiPresetId } from '@rental-os/rental-core/ai';
import { VisibleObservationHost, useVisibleObservationHost } from '@rental-os/rental-legacy-ai-admin/source/ai-native/VisibleObservationHost';
import { VisibleObservationBoundary } from '@rental-os/rental-legacy-ai-admin/source/ai-native/VisibleObservationBoundary';
import { AI_QUOTE_GOAL_LIMITS } from '@rental-os/shared';
import { AiChat } from "./archive/ai-chat/AiChat";
import type { ChatModel, ChatRespond } from "./archive/ai-chat/chat-state";
import { NativeOperatorWorkspace } from './NativeOperatorWorkspace';
import { QuoteDeliverableControl } from './QuoteDeliverableControl';
import { OperatorProvider, useOperator, type OperatorWorkbenchBinding } from './OperatorContext';
import { aiGatewayModelSelectionKey } from '@rental-os/platform-contracts/ai-gateway';
import { OPERATOR_CAPABILITIES } from './capabilities';
import { useOptionalRentalAssistantContext, useRentalAssistant } from '../host';
import { RENTAL_AGENT_TASK_SOURCE_ID } from '../agent-task-source';
import "./archive-adapter.css";

// 空模型数组会触发原组件的演示模型回退；显式不可用项只说明状态，不能作为可执行模型。
const unavailableModels: ChatModel[] = [{ id: "unavailable", name: "暂无可用模型", note: "当前环境未接通模型服务" }];
const unavailableEnglishModels: ChatModel[] = [{ id: "unavailable", name: "No model available", note: "Model service is not connected" }];
const unavailable: ChatRespond = async function* () { throw new Error("当前环境未接通 Agent 执行"); };

export function AgentWorkbenchChat(props: PlatformAgentChatProps) {
  const { home, draft, onDraftChange, preview, demoSession } = props;
  const { locale } = useLocale(), en = locale === "en-US";
  if (!preview && !demoSession && props.capability?.configuration) return <StandardChatHost {...props} />;
  if (demoSession) {
    const demoModels: ChatModel[] = [{
      id: "demo-script",
      name: en ? "Demo · No model call" : "演示 · 无模型调用",
      note: en ? "Local interactive playback" : "本地受控交互演示",
    }];
    return <AiChat
      key={`${demoSession.chatId}:${demoSession.resetVersion}`}
      className="operator-archive-chat platform-agent-chat"
      autoPlay={false}
      history={[{ id: demoSession.chatId, title: en ? "Multimodal plan · Demo" : "多式联运方案 · 演示", messages: [] }]}
      historyConversationIds={[]}
      respond={(messages, { signal }) => demoSession.respond(messages, { signal })}
      models={demoModels}
      defaultModel={demoModels[0].id}
      suggestions={[...demoSession.suggestions]}
      queuedPrompt={demoSession.queuedPrompt}
      onQueuedPromptUsed={demoSession.onQueuedPromptUsed}
      disabled={false}
      greeting={demoSession.greeting}
      placeholder={demoSession.placeholder}
      host={{
        language: locale,
        header: false,
        readOnly: true,
        scope: en ? "Demo" : "演示",
        emptyState: ({ send, disabled, hasDraft }) => <AgentConversationIntro
          title={en ? "Plan a multimodal shipment" : "规划一票多式联运"}
          description={en ? "Pick a scenario to follow the plan and review its draft in the results workspace." : "选择一个示例，跟进方案生成，在成果区核对并确认草稿。"}
          actions={demoSession.suggestions.map(suggestion => ({ id: suggestion.label, title: suggestion.label,
            description: suggestion.description, icon: suggestion.icon === 'search' ? 'report' : 'file',
            disabled: disabled || hasDraft, onSelect: () => send(suggestion.prompt ?? suggestion.label) }))} />,
        composerContext: <span className="agent-conversation-demo-note">{en ? "Demo shipment · DEMO-001" : "演示订单 · DEMO-001"}</span>,
        notice: en
          ? "Interactive demo. No model call or business change."
          : "交互演示，不调用真实模型或写入业务。",
        modelMenu: en ? "Demo mode" : "演示模式",
        modelLocked: true,
        attachments: false,
        maxInputLength: 1000,
        preserveInput: false,
        canSend: demoSession.canSend,
        sendAvailable: demoSession.canSend,
        onStop: demoSession.onStop,
      }}
    />;
  }
  const models = preview ? [{ id: "preview", name: en ? "Demo · No model call" : "演示 · 无模型调用", note: en ? "Fixed fictional conversation" : "固定虚构对话" }]
    : en ? unavailableEnglishModels : unavailableModels;
  const suggestedGoal = props.capability ? corePageText(props.capability.prompt, locale) : "";
  return <AiChat className="operator-archive-chat platform-agent-chat" autoPlay={false} initialMessages={preview ? [...preview.messages] : []}
    historyConversationIds={[]}
    respond={unavailable} models={models} defaultModel={models[0].id} suggestions={[]} disabled={Boolean(preview)}
    greeting={en ? home ? "What would you like to move forward?" : "What would you like to achieve?"
      : home ? "今天，想推进什么？" : "告诉我你要达成的目标"}
    placeholder={preview ? en ? "Read-only demo — use the results panel to continue" : "只读演示，请在右侧工作区继续体验" : en ? "Describe the outcome and any constraints…" : "描述你要完成的事情，以及需要遵守的条件…"}
    host={{ header: false, language: locale, readOnly: Boolean(preview), scope: preview ? en ? "Demo" : "演示" : en ? "Task goal" : "任务目标",
      emptyState: ({ fill, disabled, hasDraft }) => <AgentConversationIntro title={en ? "What would you like to accomplish?" : "想完成什么任务？"}
        description={props.capability ? corePageText(props.capability.description, locale) : undefined}
        actions={suggestedGoal && !preview ? [{ id: 'goal', title: en ? 'Use a suggested goal' : '填入目标示例', description: suggestedGoal,
          disabled: disabled || hasDraft, onSelect: () => { if (props.isCapabilityCurrent?.()) fill(suggestedGoal); } }] : []} />,
      composerContext: !preview && <AgentConversationSearch />,
      notice: preview ? en ? "Fictional playback. No real task or receipt is created." : "虚构回放，不创建真实任务或收据。" : en ? "Agent execution is not connected. Unsent input survives page navigation, but is not saved after refresh or sign-out."
      : "Agent 执行尚未接通。未发送输入在页面切换时保留，刷新或退出后不保存。", modelMenu: en ? "Available models" : "可用模型",
      modelLocked: true, attachments: false, maxInputLength: 4000, preserveInput: true, canSend: () => false, sendAvailable: () => false,
      composer: { value: draft, onChange: onDraftChange } }} />;
}

/** The original Assistant host supplies transport and identity. A metadata
 * mismatch stays unavailable instead of opening an unbound legacy dialogue. */
function StandardChatHost(props: PlatformAgentChatProps) {
  const host = useOptionalRentalAssistantContext();
  const { locale } = useLocale(), en = locale === 'en-US', preset = props.capability;
  const scene = preset?.coreId === 'rental' ? RENTAL_STANDARD_AI_SCENES[preset.id as RentalStandardAiPresetId] : undefined;
  const template = preset?.configuration && CoreAiConversationPresetSchema.safeParse({ coreId: preset.coreId,
    presetId: preset.id, templateVersion: preset.configuration.templateVersion, templateDigest: preset.configuration.templateDigest });
  const original = OPERATOR_CAPABILITIES.find(item => item.nativeScene === scene?.code);
  if (!host || !template || !template.success || !scene || !original || preset?.conversationScene?.code !== scene.code
    || preset.conversationScene.version !== scene.version || !props.isCapabilityCurrent?.()) return <Alert type="info"
    title={en ? 'This work capability is unavailable' : '此工作能力当前不可用'}
    description={en ? 'Its original conversation and runtime must be paired. No task has been created.' : '需要配对原会话与运行服务。没有创建或执行任务。'} />;
  const workbench: OperatorWorkbenchBinding = { preset: template.data, capability: { ...original, id: preset.id,
    name: corePageText(preset.title, locale), description: corePageText(preset.description, locale), prompt: corePageText(preset.prompt, locale) },
    conversationId: props.conversationId, admissionKey: props.admissionKey, taskId: props.taskId,
    current: () => Boolean(props.isCapabilityCurrent?.()), onConversationChange: props.onConversationChange,
    beginDraftHandoff: props.beginDraftHandoff, contextDraft: props.contextDraft };
  return <OperatorProvider workbench={workbench}><StandardConversationPage {...props} /></OperatorProvider>;
}

function StandardConversationPage(props: PlatformAgentChatProps) {
  const operator = useOperator();
  return <VisibleObservationHost surface="server_conversation" scopeKey={JSON.stringify([operator.identity, props.capability?.configuration,
    operator.activeId])} current={operator.current}><StandardConversationContents {...props} /></VisibleObservationHost>;
}

function StandardConversationContents({ conversationId, admissionKey, taskId, draft, onDraftChange, capability, contextDraft }: PlatformAgentChatProps) {
  const operator = useOperator(), controls = useAgentWorkspaceControls(), visible = useVisibleObservationHost();
  const { currentSessionEpoch, currentSessionSignal } = useRentalAssistant();
  const recordRead = useAgentConversationTaskReadRecorder(capability, RENTAL_AGENT_TASK_SOURCE_ID);
  const { locale } = useLocale(), en = locale === 'en-US';
  const loaded = useRef<string | undefined>(undefined), opened = useRef<string | null>(null), latest = useRef(operator);
  latest.current = operator;
  const selected = Boolean(conversationId && operator.matchesWorkbenchLocation(conversationId, admissionKey, taskId));
  const displayed = useRef({ visible, selected });
  displayed.current = { visible, selected };
  const originalFrame = operator.native.frame(operator.activeId);
  useEffect(() => {
    const frame = originalFrame, turn = frame?.turn, snapshot = frame?.snapshot;
    if (!visible || !selected || !frame || frame.taskRead || operator.readingOriginal || !turn?.task || !snapshot
      || frame.conversationId !== conversationId || turn.task.taskId !== snapshot.taskId
      || turn.capabilityCode !== snapshot.sceneCode || turn.capabilityVersion !== snapshot.sceneVersion
      || frame.scene !== snapshot.sceneCode) return;
    let mounted = true;
    const session = currentSessionSignal(), epoch = currentSessionEpoch();
    recordRead({ conversationId: frame.conversationId, admissionKey: turn.admissionKey, taskId: snapshot.taskId }, () => {
      const current = latest.current;
      return Boolean(mounted && !session.aborted && currentSessionSignal() === session && currentSessionEpoch() === epoch
        && displayed.current.visible && displayed.current.selected && !current.readingOriginal && current.current()
        && current.identity === operator.identity && current.activeId === operator.activeId
        && current.native === operator.native && current.native.frame(current.activeId) === frame
        && !frame.taskRead && current.matchesWorkbenchLocation(frame.conversationId, turn.admissionKey, snapshot.taskId));
    });
    return () => { mounted = false; };
  }, [originalFrame, visible, selected, conversationId, admissionKey, taskId, operator.identity, operator.activeId,
    operator.native, operator.readingOriginal, currentSessionEpoch, currentSessionSignal, recordRead]);
  useEffect(() => {
    // Defer the permitted read until commit, so StrictMode's rehearsal cannot
    // mark an aborted read as loaded. This effect never starts a model.
    const frame = requestAnimationFrame(() => {
      const current = latest.current, previous = loaded.current;
      loaded.current = conversationId;
      if (conversationId && current.capability.nativeScene) {
        if (!current.matchesWorkbenchLocation(conversationId, admissionKey, taskId))
          void current.openNative(conversationId, current.capability.nativeScene, admissionKey, taskId).catch(() => undefined);
      } else if (previous && current.native.frame(current.activeId)?.conversationId === previous) current.createConversation();
    });
    return () => cancelAnimationFrame(frame);
  }, [conversationId, admissionKey, taskId, operator.identity, operator.capability.id]);
  const hasUsefulWork = Boolean(operator.active.native || operator.active.hasOriginal
    || operator.capability.nativeScene === 'order_explanation' || operator.capability.nativeScene === 'opening_diagnosis');
  useEffect(() => {
    if (hasUsefulWork && opened.current !== operator.activeId) {
      opened.current = operator.activeId; controls.ensureOpen?.();
    }
  }, [hasUsefulWork, operator.activeId, controls.ensureOpen]);
  const models = operator.models;
  const descriptions = {
    runtime_unavailable: en ? 'This capability has no model runtime' : '此工作能力尚未接通模型运行服务',
    configuration_missing: en ? 'Model service is not configured' : '模型服务尚未配置',
    service_disabled: en ? 'Model service is disabled' : '模型服务已停用',
    no_allowed_model: en ? 'No authorized model is available' : '当前没有获准的模型',
    capability_unverified: en ? 'Required model capabilities are not verified' : '模型所需能力尚未通过验证',
    credential_missing: en ? 'Ask your administrator to configure the model service' : '请管理员完善模型服务配置',
    configuration_changed: en ? 'Model configuration has changed' : '模型配置已变化，请刷新后重新选择',
  };
  const modelNotice = models.status === 'loading' ? en ? 'Reading authorized models…' : '正在读取获准模型…'
    : models.status === 'error' ? en ? 'Model list could not be read. Refresh it before sending.' : '模型列表读取失败，请刷新后再发送。'
      : models.status === 'invalid' ? en ? 'Your previous selection expired. Choose an authorized model or organization policy.' : '原模型选择已失效，请明确选择当前模型或组织策略。'
        : models.reason ? descriptions[models.reason] : '';
  const modelChoices: ChatModel[] = models.candidates.map(candidate => ({ id: aiGatewayModelSelectionKey(candidate.selection),
    name: candidate.display === 'organization' ? en ? 'Organization policy' : '组织模型策略' : candidate.model,
    note: candidate.display === 'organization' ? en ? 'Selected by your organization' : '由组织策略选择'
      : en ? 'Organization authorized model' : '企业授权模型' }));
  if (!models.choice) modelChoices.unshift({ id: 'model-unavailable', disabled: true,
    name: models.status === 'loading' ? en ? 'Reading models…' : '读取模型…'
      : models.status === 'invalid' ? en ? 'Selection expired' : '原选择已失效' : en ? 'No model available' : '暂无可用模型', note: modelNotice });
  const selectedModel = models.choice ? aiGatewayModelSelectionKey(models.choice) : 'model-unavailable';
  const reload = () => conversationId && operator.capability.nativeScene
    ? operator.openNative(conversationId, operator.capability.nativeScene, admissionKey, taskId) : operator.readOriginal();
  return <>
    <AgentWorkspaceNavigationPortal><StandardConversationNavigation capability={capability} /></AgentWorkspaceNavigationPortal>
    {conversationId && !selected ? <Alert type="info"
      title={en ? 'Read the original conversation to continue' : '读取原对话后继续'}
      description={operator.notice || (en ? 'Its original task and results must be verified before sending another message.' : '需要先核实原任务及结果，不能在未核实的定位下发送新消息。')}
      action={<ActionButton variant="secondary" disabled={operator.active.running} label={en ? 'Read original conversation' : '读取原对话'} onAction={reload} />} /> : <AiChat className="operator-archive-chat platform-agent-chat"
      store={{ chats: operator.chats, setChats: operator.setChats, activeId: operator.activeId, objectUrls: operator.objectUrls,
        setActiveId: operator.selectConversation }} historyConversationIds={operator.capabilityThreads.map(thread => thread.id)}
      respond={(messages, options) => operator.respond(messages, options, visible)} autoPlay={false} models={modelChoices} defaultModel={selectedModel}
      onModelChange={model => models.choose(model.id)}
      suggestions={[]} disabled={!operator.enabled} greeting={operator.capability.description}
      placeholder={en ? 'Describe the goal and constraints…' : '描述目标及需要遵守的条件…'}
      host={{ header: false, language: locale, scope: en ? 'Original task' : '原任务', modelMenu: en ? 'Authorized models and policy' : '获准模型与组织策略',
        emptyState: ({ fill, disabled, hasDraft }) => <AgentConversationIntro title={en ? 'What would you like to accomplish?' : '想完成什么任务？'}
          description={operator.capability.description} actions={operator.capability.prompt ? [{ id: 'goal',
            title: en ? 'Use a suggested goal' : '填入目标示例', description: operator.capability.prompt,
            disabled: disabled || hasDraft, onSelect: () => { if (operator.current()) fill(operator.capability.prompt); } }] : []} />,
        composerContext: <AgentConversationSearch />,
        composerControls: <QuoteDeliverableControl />,
        selectedModel, onModelMenuOpen: () => { void models.read(); },
        pendingReplyModel: { id: 'original-model-pending', name: en ? 'Call information pending' : '调用信息待核对' },
        modelActions: <ActionButton variant="secondary" disabled={models.status === 'loading' || operator.active.running || !operator.current()}
          label={en ? 'Refresh model list' : '刷新模型列表'} onAction={models.read} />,
        notice: operator.notice || modelNotice || (en ? 'Uses the original conversation and task. Business changes require their original approval.'
          : '使用原会话和任务；业务变更仍经过原审批与业务校验。'),
        maxInputLength: operator.capability.nativeScene === 'quote_clarification' ? AI_QUOTE_GOAL_LIMITS.goalCharacters : 4000,
        preserveInput: true, modelLocked: operator.active.running || models.status === 'loading' || models.status === 'error' || models.status === 'unavailable',
        attachments: false, composer: { value: draft, onChange: onDraftChange, retainUntilReply: true,
          settlement: contextDraft?.captureSubmittedText ? 'host' : undefined },
        canSend: operator.canSend, sendAvailable: operator.sendAvailable, onRetry: operator.retryOriginal, onReplyStarted: operator.registerReply, onStop: operator.cancel,
        renderText: (message, body) => {
          const liveText = operator.liveTextFor(message);
          if (liveText) return <div className="chat-markdown">
            <p className="chat-state-label">{en ? 'Generating · provisional' : '生成中 · 待核实'}</p>
            <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{liveText}</p>
          </div>;
          const reference = operator.visibleReference(message);
          return reference ? <VisibleObservationBoundary reference={reference} kind="text"
            ready={operator.current() && Boolean(message.content.trim())}>{body}</VisibleObservationBoundary> : body;
        } }} />}
    <AgentWorkspaceContentPortal>{(!conversationId || selected)
      ? <NativeOperatorWorkspace visible={controls.open} tabbed />
      : <Alert type="info" title={en ? 'Original work is not verified yet' : '原任务材料尚未核实'}
        description={en ? 'Read the original conversation before showing its results and review materials.' : '先读取原对话，再展示对应成果和审批材料。'} />}</AgentWorkspaceContentPortal>
  </>;
}

/** Sidebar projection only. Reading history never creates a conversation, and
 * its local list cannot authorize a send or provide a replacement operation. */
function StandardConversationNavigation({ capability }: Pick<PlatformAgentChatProps, 'capability'>) {
  const operator = useOperator(), controls = useAgentWorkspaceControls(), { setOpenMobile, state, isMobile } = useSidebar();
  const { locale } = useLocale(), en = locale === 'en-US';
  const [reading, setReading] = useState(false), pending = useRef(false), mounted = useRef(false);
  const keyword = controls.navigationQuery?.trim().toLocaleLowerCase() ?? '';
  const matches = (label: string) => !keyword || label.toLocaleLowerCase().includes(keyword);
  const recent = en ? 'Capability conversations' : '本能力对话', archived = en ? 'Archived conversations' : '已归档对话';
  const more = en ? 'Read more conversations' : '读取更多对话';
  const rows = operator.capabilityThreads.filter(thread => (thread.hasOriginal || thread.native) && matches(thread.title));
  const expanded = isMobile || state === 'expanded';
  const hasMatches = expanded && (matches(recent) || matches(archived) || rows.length > 0 || Boolean(operator.historyPage?.next && matches(more)));
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { controls.reportNavigationMatches?.(hasMatches); return () => controls.reportNavigationMatches?.(false); },
    [controls.reportNavigationMatches, hasMatches]);
  const read = async (status: 'active' | 'archived' = 'active', beforeId?: string) => {
    if (pending.current || operator.active.running || !operator.current()) return;
    pending.current = true; setReading(true);
    try { await operator.history(status, beforeId); }
    finally { pending.current = false; if (mounted.current) setReading(false); }
  };
  const disabled = reading || operator.active.running || !operator.current();
  if (!expanded) return null;
  return <Highlight mode="parent" controlledItems value={rows.some(row => row.id === operator.activeId) ? operator.activeId : null}
    hover={false} click={false} containerClassName="rental-sidebar-navigation" className="rental-sidebar-route-highlight">
    <SidebarGroup className="agent-conversation-history"><SidebarMenu>
      {matches(recent) && <SidebarMenuItem><SidebarMenuButton disabled={disabled} tooltip={recent} data-sound="press"
        onClick={() => { void read(); }}><AnimatedIcon name="schedule" /><span>{reading ? en ? 'Reading…' : '读取中…' : recent}</span></SidebarMenuButton></SidebarMenuItem>}
      {matches(archived) && <SidebarMenuItem><SidebarMenuButton disabled={disabled} tooltip={archived} data-sound="press"
        onClick={() => { void read('archived'); }}><AnimatedIcon name="file" /><span>{archived}</span></SidebarMenuButton></SidebarMenuItem>}
      {rows.map(thread => <SidebarMenuItem key={thread.id}><HighlightItem value={thread.id} asChild><div className="rental-sidebar-route-target">
        <SidebarMenuButton tooltip={thread.title} disabled={disabled} isActive={operator.activeId === thread.id} data-sound="page"
          aria-current={operator.activeId === thread.id ? 'page' : undefined} onClick={() => {
            if (!operator.current()) return;
            setOpenMobile(false);
            if (thread.native?.conversationId && capability && controls.navigateFromSidebar) {
              controls.navigateFromSidebar(`${agentCapabilityPath(capability)}&conversation=${encodeURIComponent(thread.native.conversationId)}`);
            } else operator.selectConversation(thread.id);
          }}><AnimatedIcon name="messages" /><span>{thread.title}</span></SidebarMenuButton>
      </div></HighlightItem></SidebarMenuItem>)}
      {operator.historyPage?.next && matches(more) && <SidebarMenuItem><SidebarMenuButton disabled={disabled} tooltip={more} data-sound="press"
        onClick={() => { void read(operator.historyPage!.status, operator.historyPage!.next!); }}><AnimatedIcon name="refresh" /><span>{more}</span></SidebarMenuButton></SidebarMenuItem>}
    </SidebarMenu></SidebarGroup>
  </Highlight>;
}
