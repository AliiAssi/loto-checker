/**
 * D1 allows 100 bound values per query, so a list that can grow is bound as one JSON value:
 * `WHERE id ${IN_LIST}` with `.bind(JSON.stringify(ids))`.
 */
export const IN_LIST = 'IN (SELECT value FROM json_each(?))';

/**
 * The tickets still to check: verified and waiting (t), their draw is stored (d), and they have no
 * result for it (r) or one from before the draw was confirmed or stored again. Saving a result takes
 * the ticket off this list, so any run can go on where another one stopped.
 */
export const UNCHECKED_TICKETS = `tickets t
  JOIN draws d ON d.draw_number BETWEEN t.draw_from AND t.draw_to
  LEFT JOIN ticket_results r ON r.ticket_id = t.id AND r.draw_number = d.draw_number
  WHERE t.status = 'waiting_draw' AND t.verified = 1
    AND (r.ticket_id IS NULL OR r.draw_status <> d.status OR r.checked_at < d.fetched_at)`;
