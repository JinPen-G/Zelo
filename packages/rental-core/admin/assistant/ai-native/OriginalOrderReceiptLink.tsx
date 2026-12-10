import { useRentalAssistant } from "../host";
/** Human navigation from an independently read Core order receipt. Re-read the
 * same original before opening the registered page or reading its registered
 * next destinations; source checks surround each destination read. This grants no payment,
 * order operation or authority from a model URL or cached identifier. */
import { useEffect, useRef, useState } from 'react';
import { generatePath } from "react-router-dom";
import { useNavigate } from "../host";



import { ActionButton } from "@rental-os/platform-admin/ui";
import { isTransientRefreshError } from '@rental-os/platform-admin/runtime';
import { useAiManagementLocale } from "@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale";
import { useAgentTaskNavigation } from '@rental-os/platform-admin/core';
import { RENTAL_AGENT_TASK_SOURCE_ID } from '../agent-task-source';
import { conversationReadAccessDenied } from './conversation-read-errors';
import { RegisteredOrderActions } from './RegisteredOrderActions';

const orderIdValid = (value: unknown): value is string => typeof value === 'string'
  && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(value);



export function OriginalOrderReceiptLink({ orderId, taskId, identity, current, readOriginal, onAccessDenied }: {
  orderId: string; taskId?: string; identity: string; current(): boolean;
  readOriginal(signal: AbortSignal): Promise<string | null>; onAccessDenied?(): void;
}) {
  const { APP_ROUTES, canAccessRoute, currentSessionEpoch, currentSessionSignal, useAuthStore } = useRentalAssistant();
  const sessionSignal = currentSessionSignal();

const sessionBinding = () => {
  const auth = useAuthStore.getState();
  return JSON.stringify([auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, Boolean(auth.token), auth.sessionVerified, currentSessionEpoch()]);
};
const mayOpenOrder = () => {
  const auth = useAuthStore.getState();
  return !!auth.token && !!auth.sessionVerified && !!auth.tenant?.tenantId && !!auth.currentWorkspaceId && !!auth.user
    && canAccessRoute(APP_ROUTES.orderDetail, auth.hasPermission, auth.hasCapability,
      auth.tenant.categoryCode, Boolean(auth.user.isSaasAdmin), auth.hasTenantMembershipPermission);
};

  useAuthStore();
  const { t } = useAiManagementLocale(), navigate = useNavigate(), taskNavigation = useAgentTaskNavigation();
  const [origin] = useState(() => ({ orderId, taskId, identity, session: sessionBinding() }));
  const [visible, setVisible] = useState(() => !document.hidden);
  const [retry, setRetry] = useState(false);
  const live = useRef({ orderId, taskId, identity, current, readOriginal, onAccessDenied, taskNavigation });
  live.current = { orderId, taskId, identity, current, readOriginal, onAccessDenied, taskNavigation };
  const mounted = useRef(false), retracted = useRef(false), flight = useRef<AbortController | null>(null);
  const navigationIntent = useRef(0), displayedIntent = navigationIntent.current;
  const owns = () => mounted.current && live.current.orderId === origin.orderId && live.current.taskId === origin.taskId
    && live.current.identity === origin.identity && !sessionSignal.aborted && sessionBinding() === origin.session;
  const active = () => owns() && !retracted.current && !document.hidden && live.current.current() && mayOpenOrder();
  useEffect(() => {
    mounted.current = true;
    // Returning restores only this explicit read/navigation control. Every
    // click still rechecks the same original receipt before opening the GUI.
    const retract = () => { if (document.hidden) flight.current?.abort(); setVisible(!document.hidden); };
    const revoke = () => { retracted.current = true; flight.current?.abort(); setVisible(false); setRetry(false); };
    const unsubscribe = useAuthStore.subscribe(() => { if (sessionBinding() !== origin.session) revoke(); });
    document.addEventListener('visibilitychange', retract); sessionSignal.addEventListener('abort', revoke);
    return () => { mounted.current = false; flight.current?.abort(); unsubscribe();
      document.removeEventListener('visibilitychange', retract); sessionSignal.removeEventListener('abort', revoke); };
  }, [sessionSignal]);
  const verifyReceipt = async (signal: AbortSignal): Promise<void> => {
    if (signal.aborted || !active()) throw Error('AI_SCOPE_CHANGED');
    const originalCurrent = live.current.current;
    try {
      const originalId = await live.current.readOriginal(signal);
      if (signal.aborted || !active() || !originalCurrent()) throw Error('AI_SCOPE_CHANGED');
      if (!orderIdValid(originalId) || originalId !== origin.orderId) throw Error('AI_REVISION_CONFLICT');
      setRetry(false);
    } catch (error) {
      // The original receipt owns this withdrawal. A destination with narrower
      // access only withdraws its registered entry inside RegisteredOrderActions.
      if (conversationReadAccessDenied(error, false) && owns()) {
        retracted.current = true; setVisible(false); setRetry(false);
        live.current.onAccessDenied?.();
      } else if (!signal.aborted && active() && originalCurrent()) {
        if (isTransientRefreshError(error)) setRetry(true);
        else { retracted.current = true; setVisible(false); }
      }
      throw error;
    }
  };
  if (!visible || orderId !== origin.orderId || taskId !== origin.taskId || identity !== origin.identity || !orderIdValid(orderId)
    || sessionSignal.aborted || retracted.current || sessionBinding() !== origin.session || !current() || !mayOpenOrder()) return null;
  const receiptCurrent = live.current.current;
  return <><ActionButton label={t('打开原订单')} pendingLabel={t('正在核对')} successLabel={t('已打开原订单')}
    onAction={async () => {
      if (flight.current || !active()) throw Error('AI_SCOPE_CHANGED');
      navigationIntent.current++;
      const controller = new AbortController(); flight.current = controller; setRetry(false);
      try {
        await verifyReceipt(controller.signal);
        const state = origin.taskId ? live.current.taskNavigation({ coreId: 'rental', sourceId: RENTAL_AGENT_TASK_SOURCE_ID, taskId: origin.taskId }) : null;
        navigate(generatePath(APP_ROUTES.orderDetail.path, { id: encodeURIComponent(origin.orderId) }), { state });
      } finally { if (flight.current === controller) flight.current = null; }
    }} />{retry && <p className="muted" role="status">{t('原订单暂时无法核对，请重试读取；不会重新创建订单。')}</p>}
    <RegisteredOrderActions query={{ orderId: origin.orderId }} identity={identity} returnTaskId={origin.taskId}
      current={() => active() && receiptCurrent() && !flight.current && navigationIntent.current === displayedIntent} verify={verifyReceipt} />
  </>;
}
