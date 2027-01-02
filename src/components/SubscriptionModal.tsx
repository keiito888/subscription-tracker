import React, { useState, useEffect, useRef } from 'react';
import type {
  Subscription,
  Category,
  BillingCycle,
  SubscriptionStatus,
  UsageFrequency,
  SatisfactionLevel,
  Currency,
} from '../types/subscription';
import { CATEGORIES, CYCLE_LABELS, STATUS_LABELS, FREQUENCY_LABELS, KNOWN_SERVICES } from '../utils/constants';
import type { KnownServicePreset } from '../utils/constants';
import { addMonthsClamped, formatLocalDate } from '../utils/calculations';
import { generateSubscriptionId, getSafeHttpUrl } from '../utils/storage';
import { X, Sparkles, Star, AlertCircle } from 'lucide-react';
import { Modal } from './Modal';

interface SubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (sub: Subscription) => void;
  subscriptionToEdit?: Subscription | null;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  isOpen,
  onClose,
  onSave,
  subscriptionToEdit,
}) => {
  const [name, setName] = useState(() => subscriptionToEdit?.name ?? '');
  const [price, setPrice] = useState<number | ''>(() => subscriptionToEdit?.price ?? 1000);
  const [currency, setCurrency] = useState<Currency>(() => subscriptionToEdit?.currency ?? 'JPY');
  const [cycle, setCycle] = useState<BillingCycle>(() => subscriptionToEdit?.cycle ?? 'monthly');
  const [category, setCategory] = useState<Category>(() => subscriptionToEdit?.category ?? 'video');
  const [status, setStatus] = useState<SubscriptionStatus>(() => subscriptionToEdit?.status ?? 'active');
  const [nextBillingDate, setNextBillingDate] = useState(
    () => subscriptionToEdit?.nextBillingDate ?? formatLocalDate(addMonthsClamped(new Date(), 1))
  );
  const [paymentMethod, setPaymentMethod] = useState(
    () => subscriptionToEdit?.paymentMethod ?? 'クレジットカード'
  );
  const [cancelUrl, setCancelUrl] = useState(() => subscriptionToEdit?.cancelUrl ?? '');
  const [cancelProcedureNote, setCancelProcedureNote] = useState(
    () => subscriptionToEdit?.cancelProcedureNote ?? ''
  );
  const [usageFrequency, setUsageFrequency] = useState<UsageFrequency>(
    () => subscriptionToEdit?.usageFrequency ?? 'weekly'
  );
  const [satisfaction, setSatisfaction] = useState<SatisfactionLevel>(
    () => subscriptionToEdit?.satisfaction ?? 4
  );
  const [memo, setMemo] = useState(() => subscriptionToEdit?.memo ?? '');
  const [notifyDaysBefore, setNotifyDaysBefore] = useState(
    () => subscriptionToEdit?.notifyDaysBefore ?? 3
  );

  // 入力サジェスト候補
  const [suggestions, setSuggestions] = useState<KnownServicePreset[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [formError, setFormError] = useState('');
  const suggestContainerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showSuggestions) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestContainerRef.current &&
        !suggestContainerRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showSuggestions]);

  // サービス名入力時のオートサジェスト
  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setName(val);
    setFormError('');

    if (val.trim().length >= 1) {
      const filtered = KNOWN_SERVICES.filter(
        (p) =>
          p.name.toLowerCase().includes(val.toLowerCase()) ||
          p.keywords.some((kw) => kw.toLowerCase().includes(val.toLowerCase()))
      );
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  // サジェスト選択時の一括自動補完
  const handleSelectPreset = (preset: KnownServicePreset) => {
    setName(preset.name);
    setCategory(preset.category);
    setCurrency('JPY');
    if (preset.defaultPrice) setPrice(preset.defaultPrice);
    if (preset.defaultCycle) setCycle(preset.defaultCycle);
    setCancelUrl(preset.cancelUrl ?? '');
    setCancelProcedureNote(preset.cancelNote ?? '');
    setShowSuggestions(false);
    setFormError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('サービス名を入力してください。');
      return;
    }

    const numericPrice = typeof price === 'number' ? price : Number(price);
    if (price === '' || !Number.isFinite(numericPrice) || numericPrice < 0) {
      setFormError('金額は 0 以上の数値を入力してください。');
      return;
    }

    const trimmedUrl = cancelUrl.trim();
    const safeCancelUrl = trimmedUrl ? getSafeHttpUrl(trimmedUrl) : undefined;
    if (trimmedUrl && !safeCancelUrl) {
      setFormError('解約ページURLは http:// または https:// で始まる有効なURLを入力してください。');
      return;
    }

    setFormError('');
    const todayStr = formatLocalDate(new Date());
    const canceledAt =
      status === 'canceled'
        ? subscriptionToEdit?.status === 'canceled' && subscriptionToEdit.canceledAt
          ? subscriptionToEdit.canceledAt
          : todayStr
        : undefined;

    const subData: Subscription = {
      id: subscriptionToEdit ? subscriptionToEdit.id : generateSubscriptionId('sub'),
      name: name.trim(),
      price: numericPrice,
      currency,
      cycle,
      category,
      status,
      nextBillingDate: nextBillingDate || todayStr,
      canceledAt,
      // 請求日アンカー: 日付未変更の編集では維持し、新規作成・日付変更時は入力日を基準にする
      firstBillingDate:
        subscriptionToEdit && subscriptionToEdit.nextBillingDate === nextBillingDate
          ? subscriptionToEdit.firstBillingDate
          : nextBillingDate || todayStr,
      paymentMethod: paymentMethod.trim() || '未指定',
      cancelUrl: safeCancelUrl,
      cancelProcedureNote: cancelProcedureNote.trim() || undefined,
      usageFrequency,
      satisfaction,
      memo: memo.trim() || undefined,
      notifyDaysBefore,
      createdAt: subscriptionToEdit ? subscriptionToEdit.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    onSave(subData);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="sub-modal-title"
      maxWidthClass="max-w-2xl"
      initialFocusRef={nameInputRef}
    >
      {/* モーダルヘッダー */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 id="sub-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {subscriptionToEdit ? 'サブスクの編集' : '新しいサブスクを追加'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            サービス名を入力すると、解約リンクや料金が自動補完されます
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* フォーム */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {formError && (
          <div
            role="alert"
            className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* サービス名 (サジェスト付き) */}
        <div className="relative" ref={suggestContainerRef}>
          <label htmlFor="sub-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            サービス名 <span className="text-rose-500">*</span>
          </label>
          <input
            ref={nameInputRef}
            id="sub-name"
            type="text"
            required
            placeholder="例: Netflix, Spotify, ChatGPT Plus..."
            value={name}
            onChange={handleNameChange}
            onFocus={() => name.trim().length >= 1 && suggestions.length > 0 && setShowSuggestions(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && showSuggestions) {
                e.preventDefault();
                e.stopPropagation();
                setShowSuggestions(false);
              }
            }}
            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
          />

          {/* サジェストドロップダウン */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>自動補完プリセット (選択すると設定を自動反映)</span>
              </div>
              {suggestions.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => handleSelectPreset(p)}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-emerald-50/50 dark:hover:bg-emerald-950/50 flex items-center justify-between"
                >
                  <div>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{p.name}</span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 ml-2">
                      {CATEGORIES[p.category]?.name}
                    </span>
                  </div>
                  {p.defaultPrice && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      ¥{p.defaultPrice.toLocaleString()} / {CYCLE_LABELS[p.defaultCycle || 'monthly'].short}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 金額・通貨・周期 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sub-price" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              金額 <span className="text-rose-500">*</span>
            </label>
            <input
              id="sub-price"
              type="number"
              required
              min="0"
              step="any"
              value={price}
              onChange={(e) => {
                setPrice(e.target.value === '' ? '' : Number(e.target.value));
                setFormError('');
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label htmlFor="sub-currency" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              通貨
            </label>
            <select
              id="sub-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="JPY">JPY (円)</option>
              <option value="USD">USD (米ドル)</option>
              <option value="EUR">EUR (ユーロ)</option>
            </select>
          </div>

          <div>
            <label htmlFor="sub-cycle" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              請求周期
            </label>
            <select
              id="sub-cycle"
              value={cycle}
              onChange={(e) => setCycle(e.target.value as BillingCycle)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              {Object.entries(CYCLE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* カテゴリ & ステータス */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="sub-category" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              カテゴリ
            </label>
            <select
              id="sub-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              {Object.values(CATEGORIES).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sub-status" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              ステータス
            </label>
            <select
              id="sub-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 次回請求日・事前通知日数・決済方法 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sub-next-billing" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              次回請求日 (更新日)
            </label>
            <input
              id="sub-next-billing"
              type="date"
              required
              value={nextBillingDate}
              onChange={(e) => setNextBillingDate(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label htmlFor="sub-notify-days" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              事前通知 (何日前)
            </label>
            <input
              id="sub-notify-days"
              type="number"
              min="0"
              max="30"
              step="1"
              value={notifyDaysBefore}
              onChange={(e) => {
                const val = Math.max(0, Math.min(30, Math.floor(Number(e.target.value) || 0)));
                setNotifyDaysBefore(val);
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label htmlFor="sub-payment-method" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              決済方法
            </label>
            <input
              id="sub-payment-method"
              type="text"
              placeholder="例: 楽天カード, 三井住友カード, PayPay..."
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>

        {/* 満足度 & 利用頻度 (断捨離診断の最重要指標) */}
        <div className="p-3.5 bg-amber-50/50 dark:bg-amber-950/30 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 space-y-3">
          <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>満足度 &amp; 利用頻度 (無駄サブスク断捨離判定用)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 星評価 */}
            <div>
              <span className="block text-xs text-slate-600 dark:text-slate-300 mb-1">現在の満足度</span>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1" role="group" aria-label="満足度">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setSatisfaction(star as SatisfactionLevel)}
                      aria-label={`満足度 ${star}`}
                      aria-pressed={satisfaction === star}
                      className="p-1 hover:scale-110 transition-transform"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= satisfaction
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">★{satisfaction}</span>
              </div>
            </div>

            {/* 利用頻度 */}
            <div>
              <label htmlFor="sub-usage-frequency" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                利用頻度
              </label>
              <select
                id="sub-usage-frequency"
                value={usageFrequency}
                onChange={(e) => setUsageFrequency(e.target.value as UsageFrequency)}
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none"
              >
                {Object.entries(FREQUENCY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* 解約URL & 手順メモ */}
        <div className="space-y-2">
          <div>
            <label htmlFor="sub-cancel-url" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              解約ページURL (次回請求前の解約直通リンク)
            </label>
            <input
              id="sub-cancel-url"
              type="url"
              pattern="https?://.*"
              title="http:// または https:// で始まるURLを入力してください"
              placeholder="https://..."
              value={cancelUrl}
              onChange={(e) => {
                setCancelUrl(e.target.value);
                setFormError('');
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label htmlFor="sub-cancel-note" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              解約手順・注意点メモ
            </label>
            <input
              id="sub-cancel-note"
              type="text"
              placeholder="例: アプリ内ではなくWebブラウザから解約が必要、毎月10日締切など"
              value={cancelProcedureNote}
              onChange={(e) => setCancelProcedureNote(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>

        {/* メモ */}
        <div>
          <label htmlFor="sub-memo" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            メモ
          </label>
          <textarea
            id="sub-memo"
            rows={2}
            placeholder="契約プラン名や解約検討理由など..."
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        {/* フッターボタン */}
        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
          >
            キャンセル
          </button>
          <button
            type="submit"
            className="px-5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm shadow-emerald-200 dark:shadow-none transition-all hover:scale-105"
          >
            {subscriptionToEdit ? '変更を保存' : '登録する'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
