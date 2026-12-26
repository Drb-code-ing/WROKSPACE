// RabbitMQ 拓扑常量
// 交换机: rag.reindex/search.index/kg.graph
// 队列:  kh前缀 和本项目的其他任务区分

// RAG 交换机
export const RAG_REINDEX_EXCHANGE = 'rag.reindex.exchange';
// elastic search 交换机
export const SEARCH_INDEX_EXCHANGE = 'search.index.exchange';
// 知识图谱交换机
export const KG_GRAPH_EXCHANGE = 'kg.graph.exchange';

// RAG 队列
export const RAG_REINDEX_QUEUE = 'kh_rag.reindex.queue';
// elastic search 队列
export const SEARCH_INDEX_QUEUE = 'kh_search.index.queue';
// 知识图谱队列
export const KG_GRAPH_QUEUE = 'kh_kg.graph.queue';

// rag 新建或恢复路由键
export const RAG_RK_BY_IDS = 'rag.reindex.by_ids';
// rag 删除路由键
export const RAG_RK_DELETE = 'rag.reindex.delete';
// elastic search 路由键
export const SEARCH_RK_BY_IDS = 'search.index.document';
export const SEARCH_RK_DELETE = 'search.index.delete';
// 知识图谱路由键
export const KG_RK_BUILD_BY_IDS = 'kg.graph.build.by_ids';
export const KG_RK_DELETE = 'kg.graph.delete';
