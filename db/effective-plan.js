'use strict';

// One plan decides what a user can open and use: their most recently assigned
// active subscription or, when they have none, the free signup plan. Older
// subscriptions and other free plans add nothing. The admin user list shows the
// same plan (latest active subscription by id), so what admins see is what the
// user gets.
//
// The snippet expects the user id as $1 in the query it is placed in.
const EFFECTIVE_PLAN_ID_SQL = `(SELECT COALESCE(
  (SELECT es.plan_id
     FROM user_subscriptions es
    WHERE es.user_id = $1
      AND es.status = 'active'
      AND (es.end_date IS NULL OR es.end_date >= CURRENT_DATE)
    ORDER BY es.id DESC
    LIMIT 1),
  (SELECT ep.id
     FROM plans ep
    WHERE ep.is_free = TRUE AND ep.is_active = TRUE
    ORDER BY ep.auto_assign_on_signup DESC, ep.id ASC
    LIMIT 1)
))`;

module.exports = { EFFECTIVE_PLAN_ID_SQL };
