import React, { useState, useMemo } from 'react';
import type { Subscription, Category, Currency } from '../types/subscription';
import { SubscriptionCard } from './SubscriptionCard';
import {
  getMonthlyEquivalentJpy,
  getDaysUntilNextBilling,
  isActiveSubscription,
  isUpcomingSubscription,
  isWasteCandidate,
  normalizePaymentMethod,
} from '../utils/calculations';
import { CATEGORIES, DEFAULT_EXCHANGE_RATES } from '../utils/constants';
import { Search, Plus, Sparkles, AlertCircle } from 'lucide-react';

interface SubscriptionListProps {
  subscriptions: Subscription[];
  exchangeRates?: Record<Currency, number>;
  selectedCategory?: Category | 'all';
  onSelectCategory?: (category: Category | 'all') => void;
  selectedPaymentMethod?: string;
  onSelectPaymentMethod?: (paymentMethod: string) => void;
  onEdit: (sub: Subscription) => void;
  onDelete: (id: string) => void;
  onUpdate: (sub: Subscription) => void;
  onAddNew: () => void;
}

type FilterTab = 'all' | 'upcoming' | 'waste' | 'trial' | 'active' | 'inactive';
type SortOption = 'date_asc' | 'date_desc' | 'price_desc' | 'price_asc' | 'satisfaction_asc' | 'name';

export const SubscriptionList: React.FC<SubscriptionListProps> = ({
  subscriptions,
  exchangeRates = DEFAULT_EXCHANGE_RATES,
  selectedCategory,
  onSelectCategory,
  selectedPaymentMethod,
  onSelectPaymentMethod,
  onEdit,
  onDelete,
  onUpdate,
  onAddNew,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [internalCategory, setInternalCategory] = useState<Category | 'all'>('all');
  const [internalPaymentMethod, setInternalPaymentMethod] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_asc');

  const currentCategory = selectedCategory ?? internalCategory;
  const handleCategoryChange = onSelectCategory ?? setInternalCategory;

  const paymentMethods = useMemo(() => {
    const unique = new Set<string>();
    for (const s of subscriptions) {
      unique.add(normalizePaymentMethod(s.paymentMethod));
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [subscriptions]);

  const currentPaymentMethod = selectedPaymentMethod ?? internalPaymentMethod;
  const handlePaymentMethodChange = onSelectPaymentMethod ?? setInternalPaymentMethod;
  const effectivePaymentMethod =
    currentPaymentMethod !== 'all' && paymentMethods.includes(currentPaymentMethod)
      ? currentPaymentMethod
      : 'all';

  // 各種カウント
  const counts = useMemo(() => {
    let upcoming = 0;
    let waste = 0;
    let trial = 0;
    let active = 0;
    let inactive = 0;

    for (const s of subscriptions) {
      if (isActiveSubscription(s)) {
        active++;
      } else {
        inactive++;
      }
      if (isUpcomingSubscription(s, 7)) {
        upcoming++;
      }
      if (isWasteCandidate(s, exchangeRates)) {
        waste++;
      }
      if (s.status === 'trial') {
        trial++;
      }
    }
    return { all: subscriptions.length, upcoming, waste, trial, active, inactive };
  }, [subscriptions, exchangeRates]);

  // フィルタリング & ソート
  const filteredSubscriptions = useMemo(() => {
    return subscriptions
      .filter((sub) => {
        // 検索クエリ
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchName = sub.name.toLowerCase().includes(q);
          const matchMethod = sub.paymentMethod.toLowerCase().includes(q);
          const matchMemo = (sub.memo || '').toLowerCase().includes(q);
          if (!matchName && !matchMethod && !matchMemo) return false;
        }

        // タブフィルター
        if (activeTab === 'upcoming') {
          if (!isUpcomingSubscription(sub, 7)) return false;
        } else if (activeTab === 'waste') {
          if (!isWasteCandidate(sub, exchangeRates)) return false;
        } else if (activeTab === 'trial') {
          if (sub.status !== 'trial') return false;
        } else if (activeTab === 'active') {
          if (!isActiveSubscription(sub)) return false;
        } else if (activeTab === 'inactive') {
          if (isActiveSubscription(sub)) return false;
        }

        // カテゴリフィルター
        if (currentCategory !== 'all') {
          if (sub.category !== currentCategory) return false;
        }

        // 決済方法フィルター
        if (effectivePaymentMethod !== 'all') {
          if (normalizePaymentMethod(sub.paymentMethod) !== effectivePaymentMethod) return false;
        }

        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'date_asc': {
            const aActive = isActiveSubscription(a);
            const bActive = isActiveSubscription(b);
            if (aActive !== bActive) return aActive ? -1 : 1;
            return getDaysUntilNextBilling(a.nextBillingDate) - getDaysUntilNextBilling(b.nextBillingDate);
          }
          case 'date_desc': {
            const aActive = isActiveSubscription(a);
            const bActive = isActiveSubscription(b);
            if (aActive !== bActive) return aActive ? -1 : 1;
            return getDaysUntilNextBilling(b.nextBillingDate) - getDaysUntilNextBilling(a.nextBillingDate);
          }
          case 'price_desc':
            return getMonthlyEquivalentJpy(b, exchangeRates) - getMonthlyEquivalentJpy(a, exchangeRates);
          case 'price_asc':
            return getMonthlyEquivalentJpy(a, exchangeRates) - getMonthlyEquivalentJpy(b, exchangeRates);
          case 'satisfaction_asc':
            return a.satisfaction - b.satisfaction;
          case 'name':
            return a.name.localeCompare(b.name, 'ja');
          default:
            return 0;
        }
      });
  }, [subscriptions, searchQuery, activeTab, currentCategory, effectivePaymentMethod, sortBy, exchangeRates]);

  return (
    <div className="space-y-4">
      {/* 検索・操作ツールバー */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* 検索バー */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="サブスク名、決済方法、メモで検索"
              placeholder="サブスク名、決済方法、メモで検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
            />
          </div>

          {/* フィルター＆ソートコントロール */}
          <div className="flex flex-wrap items-center gap-2">
            {/* カテゴリセレクト */}
            <div className="relative">
              <select
                aria-label="カテゴリで絞り込み"
                value={currentCategory}
                onChange={(e) => handleCategoryChange(e.target.value as Category | 'all')}
                className="text-xs sm:text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 pr-7 text-slate-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="all">すべてのカテゴリ</option>
                {Object.values(CATEGORIES).map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 決済方法セレクト */}
            <div className="relative">
              <select
                aria-label="決済方法で絞り込み"
                value={effectivePaymentMethod}
                onChange={(e) => handlePaymentMethodChange(e.target.value)}
                className="text-xs sm:text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 pr-7 text-slate-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="all">すべての決済方法</option>
                {paymentMethods.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>

            {/* ソートセレクト */}
            <div className="relative">
              <select
                aria-label="並び順"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="text-xs sm:text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 pr-7 text-slate-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="date_asc">更新が近い順</option>
                <option value="date_desc">更新が遠い順</option>
                <option value="price_desc">月額が高い順</option>
                <option value="price_asc">月額が安い順</option>
                <option value="satisfaction_asc">満足度が低い順</option>
                <option value="name">サービス名順</option>
              </select>
            </div>
          </div>
        </div>

        {/* タブ切り替えバー */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
              activeTab === 'all'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            すべて ({counts.all})
          </button>
          <button
            onClick={() => setActiveTab('upcoming')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
              activeTab === 'upcoming'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70 dark:hover:bg-amber-900/50'
            }`}
          >
            <span>7日以内更新</span>
            <span className="font-bold">({counts.upcoming})</span>
          </button>
          <button
            onClick={() => setActiveTab('waste')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
              activeTab === 'waste'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70 dark:hover:bg-rose-900/50'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>解約推奨</span>
            <span className="font-bold">({counts.waste})</span>
          </button>
          <button
            onClick={() => setActiveTab('trial')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
              activeTab === 'trial'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            無料体験中 ({counts.trial})
          </button>
          <button
            onClick={() => setActiveTab('active')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
              activeTab === 'active'
                ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            課金中 ({counts.active})
          </button>
          <button
            onClick={() => setActiveTab('inactive')}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors ${
              activeTab === 'inactive'
                ? 'bg-slate-600 dark:bg-slate-500 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            解約済・停止中 ({counts.inactive})
          </button>
        </div>
      </div>

      {/* サブスクカード一覧 */}
      {filteredSubscriptions.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSubscriptions.map((sub) => (
            <SubscriptionCard
              key={sub.id}
              subscription={sub}
              exchangeRates={exchangeRates}
              onEdit={onEdit}
              onDelete={onDelete}
              onUpdate={onUpdate}
            />
          ))}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto mb-3">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h4 className="text-base font-bold text-slate-700 dark:text-slate-200 mb-1">
            該当するサブスクが見つかりませんでした
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 max-w-sm mx-auto">
            検索キーワードやフィルター条件を変更するか、新しいサブスクを登録してください。
          </p>
          <button
            onClick={onAddNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-all shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>新しいサブスクを追加する</span>
          </button>
        </div>
      )}
    </div>
  );
};
