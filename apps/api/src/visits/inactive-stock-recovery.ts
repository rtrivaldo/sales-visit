// Trusted SQL shared by Real and session-isolated Demo drafts. Keep all Visit
// answers and active product quantities; remove only no-longer-eligible choices.
export const recoverStockSet = `step=CASE WHEN EXISTS(SELECT 1 FROM products WHERE active=1) THEN 'stockItems' ELSE 'stockChoice' END,
 payload=json_set(json_remove(payload,'$.stockReport'),
 '$.stockItems',json((SELECT json_group_array(json(item.value)) FROM json_each(payload,'$.stockItems') item JOIN products p ON p.id=json_extract(item.value,'$.productId') WHERE p.active=1)),
 '$.stockCatalog',json((SELECT json_group_array(json_object('id',id,'name',name)) FROM (SELECT id,name FROM products WHERE active=1 ORDER BY id LIMIT 25))),
 '$.stockCatalogQuery','',
 '$.stockCatalogNext',CASE WHEN EXISTS(SELECT 1 FROM products WHERE active=1 ORDER BY id LIMIT 1 OFFSET 25) THEN (SELECT id FROM products WHERE active=1 ORDER BY id LIMIT 1 OFFSET 24) ELSE NULL END),
 revision=revision+1`;
