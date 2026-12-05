export const legacyOwner = { telegramUserId: "871331604" };
export async function populateLegacyOwner(db) {
  await db
    .prepare(
      "INSERT INTO users(id,display_name,status,role,created_at,updated_at) VALUES('tg-871331604','Legacy Admin','active','admin',1700000000000,1700000000000)"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id,first_name) VALUES('tg-871331604','871331604','Legacy')"
    )
    .run();
  for (let i = 0; i < 6; i++) {
    await db
      .prepare("INSERT INTO users(id,status,role) VALUES(?,'active','admin')")
      .bind("admin-" + i)
      .run();
    await db
      .prepare(
        "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
      )
      .bind("admin-" + i, String(900 + i))
      .run();
  }
  for (const [id, name] of [
    ["demo-admin-01", "Budi Santoso"],
    ["demo-admin-02", "Rina Handayani"],
  ])
    await db
      .prepare(
        "INSERT INTO users(id,display_name,status,role,created_at,updated_at) VALUES(?,?,'active','admin',1793664000000,1793664000000)"
      )
      .bind(id, name)
      .run();
  await db
    .prepare(
      "INSERT INTO sales_force(id,name) VALUES('real-sf','Representative SF')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO outlets(id,name) VALUES('real-out','Representative Outlet')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO products(id,name) VALUES('real-product','Representative Product')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES('real-visit','real-out','real-sf',1700000000000,'web')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES('real-stock','real-out','real-sf','real-visit',1700000000000,'web')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO stock_report_items(stock_report_id,product_id,quantity) VALUES('real-stock','real-product',0)"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('real-plan','real-sf','real-out',1)"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('existing-audit','admin-0','admin-1','enable','{}','{}')"
    )
    .run();
}
