// Live Split friend balances, shared by the browser and the server so both always show the same amount.
// ctx.me is the viewing user ({ id, display_name, username, email }). ctx.friends is their full friend list.
(function attachLiveSplitBalances(root) {
  const num = value => { const v = Number(value); return Number.isFinite(v) ? v : 0; };
  const r2 = value => Math.round(num(value) * 100) / 100;
  const textKey = value => String(value || '').trim().toLowerCase();
  const normalizePersonName = value => String(value || '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const firstNameToken = value => normalizePersonName(value).split(' ')[0] || '';
  const meOf = ctx => (ctx && ctx.me) || {};
  const meIdOf = ctx => Number(meOf(ctx).id || 0);
  const friendsOf = ctx => (ctx && Array.isArray(ctx.friends) ? ctx.friends : []);

  const isYouLabel = value => textKey(value) === 'you';
  function isCurrentUserPayer(value, ctx) {
    const payerKey = textKey(value);
    if (!payerKey) return false;
    const me = meOf(ctx);
    const displayKey = textKey(me.display_name);
    const usernameKey = textKey(me.username);
    return payerKey === 'you' || (displayKey && payerKey === displayKey) || (usernameKey && payerKey === usernameKey);
  }
  function currentUserNameKeys(ctx) {
    const me = meOf(ctx);
    const keys = [textKey(me.display_name), textKey(me.username)];
    const emailLocal = String(me.email || '').trim().toLowerCase().split('@')[0] || '';
    if (emailLocal) keys.push(textKey(emailLocal));
    return [...new Set(keys.filter(Boolean))];
  }
  function isSelfLinkedEntity(entity, ctx) {
    const meId = meIdOf(ctx);
    const linkedId = Number(entity?.linked_user_id || 0);
    if (meId > 0 && linkedId > 0 && meId === linkedId) return true;
    const keys = currentUserNameKeys(ctx);
    if (!keys.length) return false;
    return [textKey(entity?.name), textKey(entity?.linked_user_display_name), textKey(entity?.linked_user_username)]
      .filter(Boolean).some(value => keys.includes(value));
  }
  function isLikelySelfPayerForOwnGroup(payer, splits, ctx) {
    if (isCurrentUserPayer(payer, ctx)) return true;
    const payerKey = textKey(payer);
    if (!payerKey) return false;
    const knownFriendMatch = friendsOf(ctx).some(friend =>
      [textKey(friend?.name), textKey(friend?.linked_user_display_name), textKey(friend?.linked_user_username)]
        .filter(Boolean).includes(payerKey));
    if (knownFriendMatch) return false;
    // If the payer isn't one of the split participants, treat it as an owner/self alias.
    return !(splits || []).some(split => textKey(split?.friend_name) === payerKey);
  }
  function participantMatchesViewer(participant, fallbackName, ctx) {
    if (!participant) return false;
    const meId = meIdOf(ctx);
    const participantLinkedId = Number(participant?.linked_user_id || 0);
    if (meId > 0 && participantLinkedId > 0 && participantLinkedId === meId) return true;
    const viewerKeys = currentUserNameKeys(ctx);
    return [participant?.name, fallbackName].map(textKey).filter(Boolean).some(key => viewerKeys.includes(key));
  }
  function findSharedGroupSelfParticipant(participants, group, ctx) {
    const list = Array.isArray(participants) ? participants : [];
    if (!list.length) return null;
    const meId = meIdOf(ctx);
    const ownerUserId = Number(group?.owner_user_id || 0);
    const targetUserId = Number(group?.target_user_id || 0);
    const targetFriendId = Number(group?.friend_id || 0);
    const targetNameNorm = normalizePersonName(group?.friend_name || '');
    if (meId > 0) {
      const byViewerId = list.find(p => Number(p?.linked_user_id || 0) === meId);
      if (byViewerId) return byViewerId;
    }
    if (targetUserId > 0) {
      const byTargetUser = list.find(p => Number(p?.linked_user_id || 0) === targetUserId);
      if (byTargetUser) return byTargetUser;
    }
    if (targetFriendId > 0) {
      const byFriendId = list.find(p => Number(p?.friend_id || 0) === targetFriendId);
      if (byFriendId) return byFriendId;
    }
    if (targetNameNorm) {
      const byName = list.find(p => {
        const nameNorm = normalizePersonName(p?.name || '');
        if (!nameNorm) return false;
        return nameNorm === targetNameNorm
          || (firstNameToken(nameNorm) && firstNameToken(nameNorm) === firstNameToken(targetNameNorm));
      });
      if (byName) return byName;
    }
    if (meId > 0 && ownerUserId > 0 && ownerUserId === meId) {
      const ownerParticipant = list.find(p => Number(p?.linked_user_id || 0) === ownerUserId);
      if (ownerParticipant) return ownerParticipant;
    }
    return list.find(p => participantMatchesViewer(p, group?.friend_name || '', ctx)) || null;
  }

  function resolveSharedGroupContext(group, ctx) {
    const splits = Array.isArray(group?.splits) ? group.splits : [];
    const total = r2(group?.total_amount);
    const groupMode = String(group?.split_mode || '').trim().toLowerCase();
    const ownerName = String(group?.owner_name || 'Owner').trim() || 'Owner';
    const ownerUserId = Number(group?.owner_user_id || 0);
    const sumSplit = r2(splits.reduce((sum, split) => sum + num(split.share_amount), 0));
    const ownerShare = r2(total - sumSplit);
    const payerRaw = String(group?.paid_by || '').trim();
    const payerName = isYouLabel(payerRaw) ? ownerName : payerRaw;
    const payerNorm = normalizePersonName(payerName);
    const participants = [
      { key: `owner:${ownerUserId || textKey(ownerName)}`, name: ownerName, share: ownerShare,
        linked_user_id: ownerUserId > 0 ? ownerUserId : null, friend_id: null },
      ...splits.map((split, index) => ({
        key: `split:${Number(split?.id || 0) || index + 1}`,
        name: String(split?.friend_name || '').trim(),
        share: r2(split?.share_amount),
        linked_user_id: Number(split?.linked_user_id || 0) || null,
        friend_id: Number(split?.friend_id || 0) || null,
      })),
    ].filter(p => p.name);
    const sharedFriendName = String(group?.friend_name || '').trim();
    const sharedFriendLinkedUserId = Number(group?.friend_linked_user_id || group?.target_user_id || 0);
    const sharedFriendId = Number(group?.friend_id || 0);
    const sharedFriendNorm = normalizePersonName(sharedFriendName);
    let sharedFriendShare = r2(group?.friend_share_amount);
    if (!splits.length && Math.abs(sharedFriendShare) < 0.005 && sharedFriendNorm) {
      const friendIsPayer = !!payerNorm && (
        sharedFriendNorm === payerNorm
        || (firstNameToken(sharedFriendNorm) && firstNameToken(sharedFriendNorm) === firstNameToken(payerNorm))
      );
      sharedFriendShare = friendIsPayer ? 0 : ownerShare;
    }
    const hasSharedFriendParticipant = participants.some(p => (
      (sharedFriendLinkedUserId > 0 && Number(p?.linked_user_id || 0) === sharedFriendLinkedUserId)
      || (sharedFriendId > 0 && Number(p?.friend_id || 0) === sharedFriendId)
      || (sharedFriendNorm && normalizePersonName(p?.name || '') === sharedFriendNorm)
    ));
    const isPayerOnlySharedGroup = !splits.length && (sharedFriendName || sharedFriendLinkedUserId > 0 || sharedFriendId > 0);
    if (!hasSharedFriendParticipant && (sharedFriendName || sharedFriendLinkedUserId > 0 || sharedFriendId > 0)) {
      participants.push({
        key: `shared:${sharedFriendLinkedUserId || sharedFriendId || textKey(sharedFriendName)}`,
        name: sharedFriendName || 'You',
        share: sharedFriendShare,
        linked_user_id: sharedFriendLinkedUserId > 0 ? sharedFriendLinkedUserId : null,
        friend_id: sharedFriendId > 0 ? sharedFriendId : null,
      });
    }
    if (!participants.length) return null;
    const selfParticipant = findSharedGroupSelfParticipant(participants, group, ctx);
    if (!selfParticipant) return null;
    const payerParticipant = participants.find(p => {
      const nameNorm = normalizePersonName(p?.name || '');
      if (!nameNorm || !payerNorm) return false;
      return nameNorm === payerNorm || (firstNameToken(nameNorm) && firstNameToken(nameNorm) === firstNameToken(payerNorm));
    }) || null;
    return {
      total, groupMode, ownerName, ownerUserId,
      ownerKey: `owner:${ownerUserId || textKey(ownerName)}`,
      participants, selfParticipant, payerName, payerParticipant,
      selfShare: r2(selfParticipant.share),
      selfIsPayer: !!(payerParticipant && payerParticipant.key === selfParticipant.key),
      isPayerOnlySharedGroup,
    };
  }

  const AVATAR_FIELDS = ['linked_user_avatar_url', 'linked_user_display_name', 'linked_user_username'];
  function ensureRow(map, name, extra = {}) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return null;
    if (!map.has(key)) map.set(key, { key, name: String(name || '').trim(), amount: 0, linked_user_id: null, friend_id: null, ...extra });
    const row = map.get(key);
    if (extra.linked_user_id && !row.linked_user_id) row.linked_user_id = extra.linked_user_id;
    if (extra.friend_id && !row.friend_id) row.friend_id = extra.friend_id;
    AVATAR_FIELDS.forEach(field => { if (extra[field] && !row[field]) row[field] = extra[field]; });
    return row;
  }
  function ensureLinkedRow(map, linkedUserId, name, extra = {}) {
    const uid = Number(linkedUserId || 0);
    if (!(uid > 0)) return ensureRow(map, name, extra);
    const key = `u:${uid}`;
    const safeName = String(name || '').trim() || 'User';
    if (!map.has(key)) map.set(key, { key, name: safeName, amount: 0, linked_user_id: uid, friend_id: null, ...extra });
    const row = map.get(key);
    row.linked_user_id = uid;
    if (extra.friend_id && !row.friend_id) row.friend_id = extra.friend_id;
    AVATAR_FIELDS.forEach(field => { if (extra[field] && !row[field]) row[field] = extra[field]; });
    if ((!row.name || String(row.name).trim().length < 2) && safeName) row.name = safeName;
    return row;
  }
  function findExistingLinkedRowByName(map, name) {
    const key = normalizePersonName(name);
    if (!key) return null;
    for (const row of map.values()) {
      if (Number(row?.linked_user_id) <= 0) continue;
      const rowKey = normalizePersonName(row?.name);
      if (!rowKey) continue;
      if (rowKey === key) return row;
      if (firstNameToken(rowKey) && firstNameToken(rowKey) === firstNameToken(key)) return row;
    }
    return null;
  }
  function findLinkedFriendByName(appFriends = [], friendName = '') {
    const nameKey = normalizePersonName(friendName);
    if (!nameKey) return null;
    const token = firstNameToken(nameKey);
    return (appFriends || []).find(friend => {
      const friendKey = normalizePersonName(friend?.linked_user_display_name || friend?.linked_user_username || friend?.name);
      if (!friendKey) return false;
      return friendKey === nameKey || (token && firstNameToken(friendKey) === token);
    }) || null;
  }
  function findExistingLinkedRowByUserId(map, linkedUserId) {
    const uid = Number(linkedUserId);
    if (!(uid > 0)) return null;
    for (const row of map.values()) if (Number(row?.linked_user_id) === uid) return row;
    return null;
  }
  const profileExtra = (...friends) => {
    const extra = {};
    AVATAR_FIELDS.forEach(field => { extra[field] = friends.map(f => f?.[field]).find(Boolean) || ''; });
    return extra;
  };

  // One row per friend: a positive amount means they owe the viewer, negative means the viewer owes them.
  function computeRows(friends, groups, sharedGroups, ctx) {
    const allFriends = friends || [];
    const meId = meIdOf(ctx);
    const appFriends = allFriends.filter(friend => {
      const linkedId = Number(friend?.linked_user_id || 0);
      return !isSelfLinkedEntity(friend, ctx) && (!(meId > 0) || linkedId !== meId);
    });
    const friendById = new Map(allFriends.map(friend => [Number(friend.id), friend]));
    const map = new Map();
    appFriends.forEach(friend => {
      const linkedUserId = Number(friend?.linked_user_id || 0);
      const preferredName = String(friend?.linked_user_display_name || friend?.linked_user_username || friend?.name || '').trim();
      const extra = { friend_id: Number(friend.id) || null, linked_user_id: friend.linked_user_id || null, ...profileExtra(friend) };
      if (linkedUserId > 0) ensureLinkedRow(map, linkedUserId, preferredName, extra);
      else ensureRow(map, friend.name, extra);
    });

    (groups || []).forEach(group => {
      const splits = Array.isArray(group?.splits) ? group.splits : [];
      const groupMode = String(group?.split_mode || '').trim().toLowerCase();
      const shareTargetByFriendId = new Map((Array.isArray(group?.shared_targets) ? group.shared_targets : [])
        .map(item => [Number(item?.friend_id), Number(item?.target_user_id)]));
      const total = r2(group?.total_amount);
      const totalFriends = r2(splits.reduce((sum, split) => sum + num(split.share_amount), 0));
      const selfShare = r2(total - totalFriends);
      const payerName = String(group?.paid_by || '').trim();
      const payerNameKey = textKey(payerName);
      const selfIsPayer = isLikelySelfPayerForOwnGroup(payerName, splits, ctx);
      let payerHandled = false;

      splits.forEach(split => {
        const friendName = String(split?.friend_name || '').trim();
        const friendNameKey = friendName.toLowerCase();
        const linkedFriend = friendById.get(Number(split?.friend_id));
        const linkedFriendLinkedUserId = Number(linkedFriend?.linked_user_id || 0);
        const shareTargetLinkedUserId = Number(shareTargetByFriendId.get(Number(split?.friend_id)) || 0);
        const normalizedLinkedFriendUserId = (meId > 0 && linkedFriendLinkedUserId === meId) ? 0 : linkedFriendLinkedUserId;
        let splitLinkedUserId = Number(split?.linked_user_id || 0);
        if (meId > 0 && splitLinkedUserId === meId && shareTargetLinkedUserId > 0 && shareTargetLinkedUserId !== meId) {
          splitLinkedUserId = shareTargetLinkedUserId;
        }
        if (meId > 0 && splitLinkedUserId === meId) splitLinkedUserId = 0;
        const linkedByUser = splitLinkedUserId > 0 ? findExistingLinkedRowByUserId(map, splitLinkedUserId) : null;
        let fallbackFriendByUser = null;
        if (splitLinkedUserId > 0) fallbackFriendByUser = appFriends.find(friend => Number(friend?.linked_user_id) === splitLinkedUserId) || null;
        if (!fallbackFriendByUser) fallbackFriendByUser = findLinkedFriendByName(appFriends, friendName) || null;
        if (!linkedFriend && !fallbackFriendByUser && !linkedByUser) return;
        const preferredLinkedName = String(
          linkedFriend?.linked_user_display_name || linkedFriend?.linked_user_username
          || fallbackFriendByUser?.linked_user_display_name || fallbackFriendByUser?.linked_user_username
          || linkedByUser?.name || friendName || fallbackFriendByUser?.name || ''
        ).trim();
        const row = (linkedFriend && normalizedLinkedFriendUserId > 0)
          ? ensureLinkedRow(map, normalizedLinkedFriendUserId, preferredLinkedName,
            { friend_id: Number(linkedFriend.id) || null, ...profileExtra(linkedFriend, fallbackFriendByUser) })
          : linkedByUser
            || (fallbackFriendByUser
              ? ensureLinkedRow(map, splitLinkedUserId, preferredLinkedName,
                { friend_id: Number(fallbackFriendByUser?.id) || null, ...profileExtra(fallbackFriendByUser) })
              : findExistingLinkedRowByName(map, friendName));
        if (!row) return;
        const rowNameKey = String(row?.name || '').trim().toLowerCase();
        const linkedFriendNameKey = String(linkedFriend?.name || '').trim().toLowerCase();
        const fallbackNameKey = String(fallbackFriendByUser?.name || '').trim().toLowerCase();
        const splitIsPayer = !!payerNameKey && (
          payerNameKey === friendNameKey
          || (rowNameKey && payerNameKey === rowNameKey)
          || (linkedFriendNameKey && payerNameKey === linkedFriendNameKey)
          || (fallbackNameKey && payerNameKey === fallbackNameKey)
        );
        if (splitIsPayer) payerHandled = true;
        if (groupMode === 'settlement') {
          if (selfIsPayer) row.amount = r2(row.amount + num(split.share_amount));
          else if (splitIsPayer) row.amount = r2(row.amount - num(split.share_amount));
          return;
        }
        if (selfIsPayer) row.amount = r2(row.amount + num(split.share_amount));
        else if (splitIsPayer && selfShare > 0) row.amount = r2(row.amount - selfShare);
      });

      if (!selfIsPayer && selfShare > 0 && payerNameKey && !payerHandled) {
        const payerFriend = allFriends.find(friend =>
          [textKey(friend?.name), textKey(friend?.linked_user_display_name), textKey(friend?.linked_user_username)]
            .filter(Boolean).includes(payerNameKey)) || null;
        const payerLinkedId = Number(payerFriend?.linked_user_id || 0);
        const payerPreferredName = String(payerFriend?.linked_user_display_name || payerFriend?.linked_user_username
          || payerFriend?.name || payerName).trim() || payerName;
        const payerRow = payerLinkedId > 0
          ? ensureLinkedRow(map, payerLinkedId, payerPreferredName,
            { friend_id: Number(payerFriend?.id || 0) || null, ...profileExtra(payerFriend) })
          : findExistingLinkedRowByName(map, payerName)
            || ensureRow(map, payerFriend?.name || payerName, { friend_id: Number(payerFriend?.id || 0) || null });
        if (payerRow) payerRow.amount = r2(payerRow.amount - selfShare);
      }
    });

    (sharedGroups || []).forEach(group => {
      const context = resolveSharedGroupContext(group, ctx);
      if (!context) return;
      const { groupMode, participants, selfParticipant, payerParticipant, selfShare, selfIsPayer, isPayerOnlySharedGroup, ownerKey, total } = context;
      participants.forEach(participant => {
        if (participant.key === selfParticipant.key) return;
        const participantLinkedId = Number(participant?.linked_user_id || 0);
        if (meId > 0 && participantLinkedId > 0 && participantLinkedId === meId) return;
        if (!(participantLinkedId > 0)) return;
        const linkedFriend = friendsOf(ctx).find(friend => Number(friend?.linked_user_id || 0) === participantLinkedId) || null;
        if (!linkedFriend) return;
        const preferredName = String(linkedFriend?.linked_user_display_name || linkedFriend?.linked_user_username
          || participant?.name || linkedFriend?.name || '').trim();
        const row = ensureLinkedRow(map, participantLinkedId, preferredName,
          { friend_id: Number(linkedFriend?.id || participant?.friend_id || 0) || null, ...profileExtra(linkedFriend) });
        if (!row || isSelfLinkedEntity(row, ctx)) return;
        let delta = 0;
        if (groupMode === 'settlement') {
          if (selfIsPayer && selfShare > 0) delta = selfShare;
          else if (payerParticipant && payerParticipant.key === participant.key && selfShare > 0) delta = r2(0 - selfShare);
        } else if (isPayerOnlySharedGroup) {
          if (selfIsPayer && participant.key === ownerKey) delta = total;
          else if (!selfIsPayer && payerParticipant && payerParticipant.key === participant.key) delta = r2(0 - total);
        } else if (selfIsPayer) {
          delta = r2(participant.share);
        } else if (payerParticipant && payerParticipant.key === participant.key && selfShare > 0) {
          delta = r2(0 - selfShare);
        }
        if (delta !== 0) row.amount = r2(row.amount + delta);
      });
    });

    const rows = [...map.values()]
      .map(row => ({ ...row, amount: r2(row.amount) }))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.name.localeCompare(b.name));
    const oweToMe = r2(rows.filter(row => row.amount > 0).reduce((sum, row) => sum + row.amount, 0));
    const iOwe = r2(rows.filter(row => row.amount < 0).reduce((sum, row) => sum + Math.abs(row.amount), 0));
    return { rows, totals: { oweToMe, iOwe } };
  }

  // The rows the Live Split page lists: never the viewer themself.
  function visibleRows(rows, ctx) {
    const meId = meIdOf(ctx);
    return (rows || []).filter(row => !isSelfLinkedEntity(row, ctx)
      && !(meId > 0 && Number(row?.linked_user_id || 0) === meId));
  }

  // The balance shown on one friend's row, matched the way the Live Split page matches it.
  function friendBalance(rows, friend, ctx) {
    const linkedId = Number(friend?.linked_user_id || 0);
    const visible = visibleRows(rows, ctx);
    const row = (linkedId > 0 && visible.find(r => Number(r.linked_user_id) === linkedId))
      || visible.find(r => Number(r.friend_id) === Number(friend?.id));
    return r2(row?.amount || 0);
  }

  const api = { computeRows, resolveSharedGroupContext, visibleRows, friendBalance, isSelfLinkedEntity };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LiveSplitBalances = api;
})(typeof window !== 'undefined' ? window : this);
