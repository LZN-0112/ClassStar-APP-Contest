import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface MyOrgItem {
  id: string;
  name: string;
  code: string;
  grade: string | null;
  major: string | null;
  qrCodeUrl: string | null;
  orgType: string;
  category: string | null;
  logoUrl: string | null;
  description: string | null;
  maxMembers: number | null;
  role: string;
  roleLevel: 'owner' | 'admin' | 'member';
  isCommittee: boolean;
  /** 当前班级中的身份核对状态 */
  verifyStatus?: 'CONFIRMED' | 'PENDING' | 'UNVERIFIED';
  /** 当前班级是否已导入名单（学号以名单为准，不可自行修改） */
  rosterImported?: boolean;
  memberCount: number;
  joinedAt: string;
}

export interface CurrentUser {
  id: string;
  name: string;
  phone: string;
  avatar?: string;
  backgroundImage?: string;
  bio?: string;
  studentId?: string;
  role: string;
  roleLevel: 'owner' | 'admin' | 'member';
  classId?: string;
  className?: string;
  orgType?: string;
  isCommittee: boolean;
  verifyStatus?: 'CONFIRMED' | 'PENDING' | 'UNVERIFIED';
  rosterImported?: boolean;
  /** 是否加入过任一已导入名单的班级（学号以名单为准，不可自行修改） */
  hasRosterClass?: boolean;
  createdAt?: string;
}

interface CurrentUserState {
  user: CurrentUser | null;
  loading: boolean;
  error: string | null;
}

const CURRENT_ORG_KEY = 'currentOrgId';
const CURRENT_USER_KEY = 'currentUser';
/** 同一登录态下用户信息的复用时长：期间各页面直接使用内存缓存，不再重复请求 */
const CACHE_FRESH_MS = 60_000;

const listeners = new Set<() => void>();

function readCachedUser(): CurrentUser | null {
  try {
    const cached = localStorage.getItem(CURRENT_USER_KEY);
    if (!cached) return null;
    return JSON.parse(cached) as CurrentUser;
  } catch {
    localStorage.removeItem(CURRENT_USER_KEY);
    return null;
  }
}

function getAuthTokenSnapshot(): string {
  const token = localStorage.getItem('accessToken') || '';
  const refresh = localStorage.getItem('refreshToken') || '';
  return `${token}::${refresh}`;
}

function readInitialState(): CurrentUserState {
  const cached = readCachedUser();
  return { user: cached, loading: !cached, error: null };
}

/** 全局共享的用户快照：所有使用 useCurrentUser 的页面共享同一份数据 */
let snapshot: CurrentUserState = readInitialState();
let lastFetchedAt = 0;
let lastToken = getAuthTokenSnapshot();
let inflight: Promise<void> | null = null;
let generation = 0;

function broadcast() {
  listeners.forEach((listener) => listener());
}

function setSnapshot(next: CurrentUserState) {
  snapshot = next;
  broadcast();
}

function normalizeMyOrgs(rawOrgs: any[]): MyOrgItem[] {
  return rawOrgs.map((o: any) => ({
    id: o.id || o.classId,
    name: o.name || o.className,
    code: o.code || '',
    grade: o.grade || null,
    major: o.major || null,
    qrCodeUrl: o.qrCodeUrl || null,
    orgType: o.orgType,
    category: o.category || null,
    logoUrl: o.logoUrl || null,
    description: o.description || null,
    maxMembers: o.maxMembers || null,
    role: o.role,
    roleLevel: o.roleLevel || 'member',
    isCommittee: o.isCommittee || false,
    verifyStatus: o.verifyStatus,
    rosterImported: o.rosterImported || false,
    memberCount: o.memberCount || 0,
    joinedAt: o.joinedAt || '',
  }));
}

function buildCurrentUser(data: any, orgs: MyOrgItem[], currentOrgId: string): CurrentUser {
  const normalized: CurrentUser = {
    id: data.id,
    name: data.name,
    phone: data.phone,
    avatar: data.avatar,
    backgroundImage: data.backgroundImage,
    bio: data.bio,
    studentId: data.studentId,
    role: data.role,
    roleLevel: data.roleLevel || 'member',
    classId: data.classId,
    className: data.className,
    orgType: data.orgType,
    isCommittee: data.isCommittee,
    verifyStatus: data.verifyStatus,
    rosterImported: data.rosterImported,
    hasRosterClass: orgs.some((o) => o.rosterImported),
    createdAt: data.createdAt,
  };

  // 解析当前组织：优先用 localStorage.currentOrgId，否则取首个并持久化
  if (orgs.length > 0) {
    let targetOrgId = currentOrgId;
    let currentOrg = orgs.find((o) => o.id === targetOrgId);

    if (!currentOrg) {
      currentOrg = orgs[0];
      targetOrgId = currentOrg.id;
      localStorage.setItem(CURRENT_ORG_KEY, targetOrgId);
    }

    normalized.classId = currentOrg.id;
    normalized.className = currentOrg.name;
    normalized.orgType = currentOrg.orgType;
    normalized.role = currentOrg.role;
    normalized.roleLevel = currentOrg.roleLevel;
    normalized.isCommittee = currentOrg.isCommittee;
    normalized.verifyStatus = currentOrg.verifyStatus;
    normalized.rosterImported = currentOrg.rosterImported;
  } else {
    // 无任何组织，清空 currentOrgId
    localStorage.removeItem(CURRENT_ORG_KEY);
    normalized.classId = undefined;
    normalized.className = undefined;
    normalized.orgType = undefined;
  }

  return normalized;
}

/**
 * 拉取当前用户信息（全局去重）：
 * - 并发调用会共享同一个请求；
 * - 缓存未过期且已有用户数据时直接复用，不重复打接口；
 * - 登录账号变化或强制刷新（force）时重新请求。
 */
function ensureCurrentUser(force = false): void {
  const token = getAuthTokenSnapshot();
  if (token !== lastToken) {
    // 登录/退出/切换账号：丢弃旧账号的内存状态
    lastToken = token;
    generation += 1;
    inflight = null;
    lastFetchedAt = 0;
    snapshot = readInitialState();
    broadcast();
  }

  if (!snapshot.user) {
    const cached = readCachedUser();
    if (cached) {
      setSnapshot({ user: cached, loading: false, error: null });
    }
  }

  if (!force && snapshot.user && Date.now() - lastFetchedAt < CACHE_FRESH_MS) {
    return;
  }
  if (!force && inflight) {
    return;
  }

  if (force) {
    // 丢弃进行中的旧请求（例如切换组织前的请求），避免旧结果覆盖新组织信息
    generation += 1;
    inflight = null;
  }
  const currentGeneration = generation;
  const requestToken = lastToken;

  if (!snapshot.user) {
    setSnapshot({ ...snapshot, loading: true, error: null });
  }

  const task = Promise.all([api.get('/auth/me'), api.get('/classes/my')])
    .then(([meRes, orgsRes]) => {
      if (currentGeneration !== generation || requestToken !== getAuthTokenSnapshot()) return;
      const data = meRes.data?.data || meRes.data;
      const rawOrgs = orgsRes.data?.data || orgsRes.data || [];
      const orgs = normalizeMyOrgs(rawOrgs);
      const normalized = buildCurrentUser(data, orgs, getCurrentOrgId());
      lastFetchedAt = Date.now();
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(normalized));
      setSnapshot({ user: normalized, loading: false, error: null });
    })
    .catch((err) => {
      if (currentGeneration !== generation) return;
      setSnapshot({
        ...snapshot,
        loading: false,
        error: (err as Error)?.message || '获取用户信息失败',
      });
    })
    .finally(() => {
      if (currentGeneration === generation) {
        inflight = null;
      }
    });

  inflight = task;
}

/** 供资料修改后同步更新全局缓存（头像、背景、姓名等） */
export function updateCachedCurrentUser(patch: Partial<CurrentUser>): void {
  if (!snapshot.user) return;
  const updated = { ...snapshot.user, ...patch };
  try {
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(updated));
  } catch {
    // 忽略本地存储异常
  }
  setSnapshot({ ...snapshot, user: updated });
}

/** 退出登录等场景主动清空内存缓存 */
export function resetCurrentUserCache(): void {
  generation += 1;
  inflight = null;
  lastFetchedAt = 0;
  lastToken = getAuthTokenSnapshot();
  snapshot = { user: null, loading: false, error: null };
  broadcast();
}

/**
 * 读取当前选中的组织 ID
 */
export function getCurrentOrgId(): string {
  return localStorage.getItem(CURRENT_ORG_KEY) || '';
}

/**
 * 切换当前组织：写入 currentOrgId 并同步更新 currentUser 缓存中的组织相关字段，
 * 以便所有读取 currentUser 缓存的页面立即感知切换。
 */
export function setCurrentOrg(org: MyOrgItem): void {
  localStorage.setItem(CURRENT_ORG_KEY, org.id);

  const cached = localStorage.getItem(CURRENT_USER_KEY);
  if (cached) {
    try {
      const user = JSON.parse(cached) as CurrentUser;
      user.classId = org.id;
      user.className = org.name;
      user.orgType = org.orgType;
      user.role = org.role;
      user.roleLevel = org.roleLevel;
      user.isCommittee = org.isCommittee;
      user.verifyStatus = org.verifyStatus;
      user.rosterImported = org.rosterImported;
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    } catch {
      // 缓存损坏则忽略，下次 useCurrentUser 会重建
    }
  }

  if (snapshot.user) {
    lastFetchedAt = 0;
    setSnapshot({
      ...snapshot,
      user: {
        ...snapshot.user,
        classId: org.id,
        className: org.name,
        orgType: org.orgType,
        role: org.role,
        roleLevel: org.roleLevel,
        isCommittee: org.isCommittee,
        verifyStatus: org.verifyStatus,
        rosterImported: org.rosterImported,
      },
    });
  }
}

export function useCurrentUser() {
  const [state, setState] = useState<CurrentUserState>(() => snapshot);

  useEffect(() => {
    const listener = () => setState(snapshot);
    listeners.add(listener);
    // 同步订阅前可能发生的变化
    setState(snapshot);

    const handleStorageChange = (event: StorageEvent) => {
      if (
        event.key &&
        event.key !== CURRENT_ORG_KEY &&
        event.key !== CURRENT_USER_KEY &&
        event.key !== 'accessToken' &&
        event.key !== 'refreshToken'
      ) {
        return;
      }
      ensureCurrentUser(true);
    };
    const handleOrgChanged = () => {
      const cached = readCachedUser();
      if (cached) {
        setSnapshot({ ...snapshot, user: cached, loading: false });
      }
      ensureCurrentUser(true);
    };

    window.addEventListener('storage', handleStorageChange);
    // Also listen for custom event for same-tab updates
    window.addEventListener('orgChanged', handleOrgChanged);

    ensureCurrentUser();

    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('orgChanged', handleOrgChanged);
    };
  }, []);

  return { user: state.user, loading: state.loading, error: state.error };
}
