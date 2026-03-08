---
name: mobile
description: "Mobile app engineering for duki-ai-news. Use when: implementing or reviewing React Native / Expo screens, article feed, article detail, swipe gestures, trust badges, multi-angle summary toggles, anchor highlights, provenance panels, NewsForge composer, source health page, SmartDigest, push notifications, real-time unseen feed, read-catcher deep links, Zustand store slices, React Query hooks, SSE streaming, NativeWind styling, design tokens, Reanimated animations, or any mobile screen from the PRD. Follows patterns from the memory-ai reference mobile app."
argument-hint: "Describe the screen, component, or interaction to implement (e.g., 'unseen feed with swipe-to-mark-seen', 'article card with trust badge', 'multi-angle summary toggle', 'provenance panel')"
---

# Mobile Engineering — duki-ai-news

## Reference Codebase

Built on top of the **memory-ai** mobile app. Mirror its conventions unless a news-specific reason exists to diverge.

| Concern | memory-ai pattern | duki-ai-news adaptation |
|---------|-------------------|------------------------|
| Framework | React Native 0.74 + Expo 51 | Same |
| Language | TypeScript 5.3 | Same |
| Navigation | Expo Router v3 (file-based) | Same structure; different screen set |
| State | Zustand | Extended: `feedStore`, `seenStore`, `newsforgeStore` |
| Data fetching | Axios + React Query (60s stale, 5m gc) | Same; add `articlesApi`, `sourcesApi`, `newsforgeApi` |
| Styling | NativeWind 4 (Tailwind CSS for RN) | Same + semantic token classes |
| Design tokens | `constants/theme.ts` | Extended: trust tier colors, AI accent, unseen dot |
| Theme | Light/dark via `ThemeContext` | Same |
| Animations | Reanimated 3 springs + Animated.timing | Extended: swipe-to-mark-seen, anchor popover |
| Haptics | `expo-haptics` | Same usage points + swipe confirm feedback |
| Streaming | SSE via `XMLHttpRequest` (chat pattern) | Reused for real-time unseen feed + search |
| Auth | JWT + AsyncStorage + Google OAuth | Same |
| Push | Not in memory-ai | `expo-notifications` for breaking news |
| Deep links | `memoryai://` scheme | `dukinews://seen?url=` for read-catcher |
| Testing | Jest + jest-expo | Same |

---

## Project Structure

```
mobile/
├── app/
│   ├── (tabs)/
│   │   ├── _layout.tsx            # Tab bar: Feed, Search, Digest, NewsForge, Profile
│   │   ├── feed.tsx               # Unseen feed — primary screen
│   │   ├── search.tsx             # Semantic search with SSE streaming
│   │   ├── digest.tsx             # SmartDigest
│   │   ├── newsforge.tsx          # NewsForge job list
│   │   └── profile.tsx            # Account, preferences, trust filters
│   ├── article/[id].tsx           # Article detail modal
│   ├── article/[id]/anchors.tsx   # Deep-dive anchor highlight view (snapshot)
│   ├── sources/[id].tsx           # Source health + settings
│   ├── newsforge/
│   │   ├── compose.tsx            # Brief → draft composer
│   │   └── [jobId]/review.tsx     # Editor review panel
│   └── _layout.tsx                # Root layout: auth gate, QueryClient, ThemeProvider
├── components/
│   ├── feed/
│   │   ├── ArticleCard.tsx        # Feed card (default disclosure level)
│   │   ├── ArticleCardExpanded.tsx # Expanded disclosure level inline
│   │   └── FeedHeader.tsx         # "N unseen" count + trust filter chips
│   ├── article/
│   │   ├── AngleTabs.tsx          # Summary / Context / Implications toggle
│   │   ├── AnchorText.tsx         # Highlighted text with popover
│   │   ├── ProvenancePanel.tsx    # Collapsible provenance drawer
│   │   └── TrustBadge.tsx         # Source health indicator chip
│   ├── newsforge/
│   │   ├── DraftEditor.tsx        # Rich diff view (original vs edited)
│   │   └── ProvenanceCard.tsx     # Mandatory AI watermark + sources panel
│   ├── ui/
│   │   ├── AIBadge.tsx            # Persistent AI-generated watermark
│   │   ├── UnseenDot.tsx          # Purple freshness dot
│   │   ├── TrustGauge.tsx         # Compact 0–1 health gauge
│   │   └── SwipeableRow.tsx       # Reusable swipe gesture row
│   └── SimpleMarkdown.tsx         # From memory-ai (unchanged)
├── services/
│   └── api.ts                     # All API clients — extend memory-ai pattern
├── store/
│   ├── authStore.ts               # From memory-ai (unchanged)
│   ├── settingsStore.ts           # From memory-ai (unchanged)
│   ├── feedStore.ts               # Unseen feed items, pagination state
│   ├── seenStore.ts               # Local seen cache (before server sync)
│   └── newsforgeStore.ts          # Active job, draft state, editor diffs
├── hooks/
│   ├── useUnseenFeed.ts           # React Query hook: GET /articles/unseen
│   ├── useMarkSeen.ts             # Mutation + optimistic update + seenStore write
│   ├── useAngleSummary.ts         # React Query hook per angle (lazy)
│   ├── useAnchors.ts              # React Query hook: GET /articles/:id/anchors
│   ├── useSourceHealth.ts         # React Query hook: GET /sources/:id/health
│   └── useNewsforgeStream.ts      # SSE hook for generation streaming
├── constants/
│   ├── theme.ts                   # Extended from memory-ai — see Design Tokens
│   └── ThemeContext.tsx           # From memory-ai (unchanged)
├── utils/
│   ├── seenCache.ts               # AsyncStorage wrapper for local seen log
│   ├── trustColor.ts              # Map score → semantic token
│   └── deepLink.ts                # Handle dukinews:// read-catcher URLs
├── i18n/                          # From memory-ai (extend with news strings)
└── app.json                       # Scheme: "dukinews", bundle: com.dukiai.news
```

---

## Design Tokens (extended from memory-ai)

```typescript
// constants/theme.ts — additions on top of memory-ai Colors

export const NewsColors = {
  // Trust tiers — always paired with icon (never color alone)
  trustHigh:    { light: '#1A7F4B', dark: '#22C55E' },  // verified source
  trustMid:     { light: '#B45309', dark: '#F59E0B' },  // moderate / developing
  trustLow:     { light: '#B91C1C', dark: '#EF4444' },  // flagged / low-score
  // AI content — persistent, never optional
  aiAccent:     { light: '#2563EB', dark: '#60A5FA' },
  // Freshness indicator for new unseen items
  unseenDot:    { light: '#7C3AED', dark: '#A78BFA' },
  // Article backgrounds — off-white / charcoal (not pure white/black)
  articleBg:    { light: '#F7F7F5', dark: '#1A1A1E' },
} as const;

// Typography additions
export const NewsTypography = {
  feedHeadline:   { fontSize: 17, fontWeight: '600', lineHeight: 22 },  // serif
  feedSummary:    { fontSize: 14, fontWeight: '400', lineHeight: 20 },  // sans
  articleBody:    { fontSize: 16, fontWeight: '400', lineHeight: 26 },  // serif, 1.625 ratio
  articleHeadline:{ fontSize: 22, fontWeight: '700', lineHeight: 28 },
  trustLabel:     { fontSize: 11, fontWeight: '600', lineHeight: 14 },
  aiLabel:        { fontSize: 11, fontWeight: '700', lineHeight: 14 },
} as const;
```

---

## Data Fetching & API Clients

### Extend `services/api.ts` (memory-ai pattern)

```typescript
// --- Articles ---
export const articlesApi = {
  unseen: (params: UnseenParams) =>
    api.get<UnseenResponse>('/api/v1/articles/unseen', { params }),

  get: (id: string) =>
    api.get<Article>(`/api/v1/articles/${id}`),

  markSeen: (id: string, context: MarkSeenBody) =>
    api.post(`/api/v1/articles/${id}/mark-seen`, context),

  getAngle: (id: string, angle: SummaryAngle) =>
    api.get<Summary>(`/api/v1/articles/${id}/summary`, { params: { angle } }),

  getAnchors: (id: string) =>
    api.get<Anchor[]>(`/api/v1/articles/${id}/anchors`),

  search: (q: string) =>
    api.get<Article[]>('/api/v1/articles/search', { params: { q } }),

  // SSE streaming search — same XHR pattern as memory-ai chatApi.stream()
  searchStream: (
    q: string,
    onResults: (articles: Article[]) => void,
    onToken: (token: string) => void,
    onDone: () => void,
    onError: (err: string) => void,
  ) => { /* XHR SSE — see memory-ai chatApi.stream() for template */ },
};

// --- Sources ---
export const sourcesApi = {
  get:    (id: string) => api.get<Source>(`/api/v1/sources/${id}`),
  health: (id: string) => api.get<SourceHealth>(`/api/v1/sources/${id}/health`),
  create: (body: CreateSourceBody) => api.post<Source>('/api/v1/sources', body),
  update: (id: string, body: UpdateSourceBody) => api.put(`/api/v1/sources/${id}`, body),
};

// --- NewsForge ---
export const newsforgeApi = {
  generate: (body: GenerateBody) =>
    api.post<GenerationJob>('/api/v1/generate', body),

  getJob: (jobId: string) =>
    api.get<GenerationJob>(`/api/v1/generation_jobs/${jobId}`),

  review: (jobId: string, body: ReviewBody) =>
    api.put(`/api/v1/generation_jobs/${jobId}/review`, body),

  publish: (jobId: string) =>
    api.post(`/api/v1/generation_jobs/${jobId}/publish`),
};
```

---

## React Query Hooks

### Unseen Feed

```typescript
// hooks/useUnseenFeed.ts
export function useUnseenFeed(filters: FeedFilters) {
  return useInfiniteQuery({
    queryKey: ['articles', 'unseen', filters],
    queryFn: ({ pageParam = 0 }) =>
      articlesApi.unseen({ ...filters, offset: pageParam, limit: 20 }),
    getNextPageParam: (last, pages) =>
      last.has_more ? pages.length * 20 : undefined,
    staleTime: 30_000,   // 30s — news is time-sensitive; fresher than memory-ai default
    gcTime: 2 * 60_000,
    refetchOnReconnect: true,
  });
}
```

### Mark Seen (optimistic)

```typescript
// hooks/useMarkSeen.ts
export function useMarkSeen() {
  const queryClient = useQueryClient();
  const { addSeen } = useSeenStore();

  return useMutation({
    mutationFn: ({ id, url }: { id: string; url: string }) =>
      articlesApi.markSeen(id, { method: 'app', device: Platform.OS }),

    // Optimistic: remove from feed immediately, store locally
    onMutate: async ({ id, url }) => {
      await queryClient.cancelQueries({ queryKey: ['articles', 'unseen'] });
      addSeen(id, url);  // seenStore local write
      const prev = queryClient.getQueryData(['articles', 'unseen']);
      queryClient.setQueryData(['articles', 'unseen'], (old: any) =>
        removeArticleFromPages(old, id));
      return { prev };
    },

    onError: (_, __, ctx) => {
      // Roll back + show undo toast
      queryClient.setQueryData(['articles', 'unseen'], ctx?.prev);
    },
  });
}
```

### Lazy Angle Summary

```typescript
// hooks/useAngleSummary.ts
export function useAngleSummary(articleId: string, angle: SummaryAngle, enabled: boolean) {
  return useQuery({
    queryKey: ['summary', articleId, angle],
    queryFn: () => articlesApi.getAngle(articleId, angle),
    enabled,                 // only fetch when user expands this angle
    staleTime: 10 * 60_000, // summaries are stable
  });
}
```

---

## Key Screens

### Feed Screen (`app/(tabs)/feed.tsx`)

**Pattern:** F-pattern scanning — headline top-left, summary left-aligned, metadata + trust badge below.

```typescript
// Three disclosure levels rendered as: ArticleCard (default) → ArticleCardExpanded (tap) → article/[id] (deep)
export default function FeedScreen() {
  const { data, fetchNextPage, hasNextPage, isLoading } = useUnseenFeed(filters);
  const articles = useMemo(() => flattenPages(data), [data]);

  return (
    <View className="flex-1 bg-[#F7F7F5] dark:bg-[#1A1A1E]">
      <FeedHeader unseenCount={data?.pages[0]?.total_unseen} />
      <FlashList
        data={articles}
        renderItem={({ item }) => (
          <SwipeableRow
            onSwipeRight={() => markSeen(item.id, item.url)}   // mark seen
            onSwipeLeft={() => saveArticle(item.id)}           // save to reading list
          >
            <ArticleCard article={item} />
          </SwipeableRow>
        )}
        onEndReached={fetchNextPage}
        onEndReachedThreshold={0.3}
        estimatedItemSize={140}
      />
    </View>
  );
}
```

**Rules:**
- Use `FlashList` (not `FlatList`) for virtualized feed performance
- Swipe-right = mark seen: 5-second undo snackbar, no confirmation modal
- Swipe-left = save: optimistic, same undo pattern
- Reveal swipe hint overlay on first launch only (`AsyncStorage` flag)
- Real-time new items: fade-in animation ≤ 150ms, unseen dot, auto-remove after 24h

### Article Card (`components/feed/ArticleCard.tsx`)

Default disclosure level — nothing beyond this shown on load:

```typescript
// Required anatomy (F-pattern, left-to-right):
// Row 1: [Unseen dot?] [Headline — feedHeadline typography]
// Row 2: [1-line extractive summary — feedSummary typography]
// Row 3: [Source name] · [Timestamp] · [TrustBadge] · [AIBadge?]

export function ArticleCard({ article }: { article: Article }) {
  return (
    <Pressable onPress={() => router.push(`/article/${article.id}`)}>
      <View className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <View className="flex-row items-center gap-2 mb-1">
          {article.is_new && <UnseenDot />}
          <Text style={NewsTypography.feedHeadline} numberOfLines={2}>
            {article.title}
          </Text>
        </View>
        <Text style={NewsTypography.feedSummary} numberOfLines={2} className="mb-2 text-gray-600 dark:text-gray-400">
          {article.extractive_summary}
        </Text>
        <View className="flex-row items-center gap-2">
          <Text className="text-xs text-gray-400">{article.source.name}</Text>
          <Text className="text-xs text-gray-400">·</Text>
          <Text className="text-xs text-gray-400">{formatRelativeTime(article.published_at)}</Text>
          <TrustBadge score={article.trust_score} />
          {article.is_ai_assisted && <AIBadge />}
        </View>
      </View>
    </Pressable>
  );
}
```

### Article Detail (`app/article/[id].tsx`)

Z-pattern above fold → F-pattern for body.

```
[Headline — Z top-left]         [AIBadge (if AI-assisted) — Z top-right]
[AngleTabs: Summary/Context/Implications]
[Active angle summary text]
[Anchor count chip: "4 sources →"]  →  routes to /article/[id]/anchors
[Divider]
[Full article body (snapshot plaintext)]
[Bottom bar: Mark Seen · Save · Share · View Original]
```

```typescript
export default function ArticleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [angle, setAngle] = useState<SummaryAngle>('summary');
  const { data: article } = useQuery(...);
  const { data: summary, isLoading: summaryLoading } =
    useAngleSummary(id, angle, true);  // always enabled on detail screen

  return (
    <ScrollView className="flex-1 bg-[#F7F7F5] dark:bg-[#1A1A1E]">
      <View className="px-4 pt-4">
        {article?.is_ai_assisted && <AIBadge style="prominent" className="mb-3" />}
        <Text style={NewsTypography.articleHeadline}>{article?.title}</Text>
        <TrustBadge score={article?.trust_score} showLabel />
      </View>

      {/* Expanded disclosure: angle tabs */}
      <AngleTabs active={angle} onChange={setAngle} />
      <SummaryPanel text={summary?.text} loading={summaryLoading} angle={angle} />
      <AnchorCountChip
        count={summary?.anchor_count}
        onPress={() => router.push(`/article/${id}/anchors`)}
      />

      {/* Deep-dive: ProvenancePanel — collapsed by default */}
      <ProvenancePanel summary={summary} defaultOpen={false} />

      <ArticleBody plaintext={article?.plaintext} />
    </ScrollView>
  );
}
```

### Anchor Highlight View (`app/article/[id]/anchors.tsx`)

Third disclosure level — shows original snapshot with highlights.

```typescript
// AnchorText renders a Pressable Text span with a subtle background tint
// Tapping reveals a popover (bottom sheet) with snippet, confidence, and source link
export function AnchorText({ text, anchor, onPress }: AnchorTextProps) {
  return (
    <Pressable onPress={() => onPress(anchor)}>
      <Text style={{ backgroundColor: colors.trustHigh + '22' }}>{text}</Text>
    </Pressable>
  );
}

// Anchor popover (bottom sheet):
// [Source snippet — blockquote style]
// [Confidence: 0.92]
// [→ View full original]
// Dismiss: tap outside or swipe down
```

### SwipeableRow (`components/ui/SwipeableRow.tsx`)

Reusable, consistent with memory-ai gesture patterns but adds news-specific actions.

```typescript
// Uses Reanimated + GestureDetector (react-native-gesture-handler)
// Swipe right threshold: 80px → mark seen (green underlay, checkmark icon)
// Swipe left threshold: 80px → save (purple underlay, bookmark icon)
// Haptic: Light impact at threshold, Medium on release (confirm)
// Visual: underlay reveals progressively as user drags
// After threshold: snap action, remove from list with fade-out (150ms)
// Before threshold: spring back
```

### NewsForge Composer (`app/newsforge/compose.tsx`)

Wizard pattern — one decision per step.

```
Step 1: Brief input (single multiline text field, placeholder examples)
Step 2: Source selection (search + pick from unseen feed articles, max 5)
Step 3: Generating (streaming progress with SSE token display)
Step 4: Draft review → Edit inline → Approve / Reject
Step 5: Provenance panel (mandatory before publish button enables)
```

```typescript
// useNewsforgeStream.ts — same XHR SSE pattern as memory-ai chatApi.stream()
export function useNewsforgeStream(jobId: string | null) {
  const [tokens, setTokens] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    // XHR SSE: same implementation as memory-ai chatApi.stream()
    // events: { type: 'token', content: '...' } | { type: 'done' }
  }, [jobId]);

  return { draft: tokens, done };
}
```

**Publish gate**: publish button disabled until `ProvenanceCard` has been viewed (track `hasViewedProvenance` in local state). AI watermark badge always visible on published card.

---

## Zustand Store Slices

### feedStore

```typescript
// store/feedStore.ts
interface FeedState {
  trustFilter: number;        // minimum trust score (0–1, default: 0)
  anglePreference: SummaryAngle;
  isRealtimeEnabled: boolean;
  setTrustFilter: (score: number) => void;
  setAnglePreference: (angle: SummaryAngle) => void;
}
```

### seenStore

```typescript
// store/seenStore.ts
interface SeenState {
  // Local cache of seen IDs to keep feed optimistic without server round-trip
  seenIds: Set<string>;
  seenUrls: Set<string>;
  addSeen: (id: string, url: string) => void;
  isSeen: (id: string) => boolean;
  // Persisted to AsyncStorage for cross-session consistency
}
```

### newsforgeStore

```typescript
// store/newsforgeStore.ts
interface NewsforgeState {
  brief: string;
  selectedArticleIds: string[];
  activeJobId: string | null;
  hasViewedProvenance: boolean;
  setBrief: (text: string) => void;
  toggleArticle: (id: string) => void;
  setActiveJob: (id: string) => void;
  markProvenanceViewed: () => void;
  reset: () => void;
}
```

---

## Push Notifications

```typescript
// utils/notifications.ts — uses expo-notifications
// Register on login, send token to backend via PATCH /api/v1/preferences

// Notification types:
// breaking_news  → high-priority, sound, immediate
// digest_ready   → low-priority, silent, per user schedule
// job_reviewed   → NewsForge job approved/rejected by editor

// Foreground handler: show in-app banner (react-native-toast-message style)
// Background: standard OS notification
// Deep link on tap:
//   breaking_news  → /article/{id}
//   digest_ready   → /(tabs)/digest
//   job_reviewed   → /newsforge/{jobId}/review
```

---

## Read-Catcher Deep Link

```typescript
// utils/deepLink.ts
// Scheme: dukinews://seen?url=https%3A%2F%2F...&article_id=UUID

// In app/_layout.tsx addListener('url', handler):
export function handleDeepLink(url: string) {
  const parsed = Linking.parse(url);
  if (parsed.hostname === 'seen' && parsed.queryParams?.url) {
    const articleUrl = decodeURIComponent(parsed.queryParams.url as string);
    const articleId = parsed.queryParams.article_id as string | undefined;
    // Optimistic local mark
    seenStore.addSeen(articleId ?? '', articleUrl);
    // Server sync (fire-and-forget)
    articlesApi.markSeen(articleId ?? '', { method: 'extension', device: 'browser' });
    // Remove from feed if visible
    queryClient.invalidateQueries({ queryKey: ['articles', 'unseen'] });
  }
}
```

---

## Animation Conventions

| Interaction | Library | Spec |
|-------------|---------|------|
| Swipe-to-mark-seen | Reanimated + GestureDetector | Spring k=300, damping=20; haptic at threshold |
| Feed item removal | Reanimated `withTiming` | 150ms fade-out + height collapse |
| New item arrival | Reanimated `withTiming` | 150ms fade-in; respect `prefers-reduced-motion` |
| Angle tab switch | `Animated.timing` | 200ms crossfade between summary texts |
| Anchor popover | Bottom sheet slide | 300ms spring; backdrop fade |
| Provenance panel expand | `Animated.timing` height | 250ms ease-out |
| Tab icons | Reanimated spring | From memory-ai (unchanged) |

Reduced-motion: check `AccessibilityInfo.isReduceMotionEnabled()` on mount; disable all `withTiming`/`withSpring` when true and apply instant snap.

---

## Accessibility Baselines

- All `TrustBadge`, `AIBadge`, `UnseenDot` have `accessibilityLabel` (do not rely on color alone)
- Anchor highlights have `accessibilityRole="button"` and visible focus rings
- Feed updates announced via `AccessibilityInfo.announceForAccessibility` (polite, max once per batch)
- Swipe actions have accessible alternatives: long-press context menu with same options
- Minimum pressable area: 44×44pt (iOS) / 48×48dp (Android) enforced via `hitSlop`

---

## Procedure: Implementing a New Screen

1. **Identify PRD screen** (see [prd.md](../../prd.md) §8) and the three disclosure levels it needs
2. **Create file** at the correct Expo Router path (`app/...`)
3. **Wire data** via the appropriate `hooks/use*.ts` hook (create the hook if it doesn't exist)
4. **Apply scanning pattern** from the scientific-ux skill (F-pattern for feeds, Z-pattern for detail, wizard for NewsForge)
5. **Apply design tokens** from `constants/theme.ts` — use `NewsColors` and `NewsTypography`
6. **Wire animations** per the Animation Conventions table above
7. **Add accessibility** labels to all trust/AI/unseen signals
8. **Write a test** (Jest): render component with mock data, assert critical elements present

---

## Key Constraints

- **AIBadge is never optional** on AI-generated or AI-assisted content — always rendered, never hidden by a user setting
- **Provenance viewed before publish** — `newsforgeStore.hasViewedProvenance` must be `true` to enable publish CTA
- **Optimistic UI everywhere** for mark-seen, save, archive — undo snackbar (5s), no confirmation dialogs for reversible actions
- **Destructive actions only require dialogs**: "Mark all seen", "Remove source", "Delete account"
- **seenStore + AsyncStorage** — local seen state must survive app restart; sync to server best-effort
- **Bloom filter is server-side** — mobile only maintains `seenStore` as an optimistic cache; authoritative state lives in Redis + Postgres on the backend
- **FlashList over FlatList** for all list screens — required for 60fps feed performance
