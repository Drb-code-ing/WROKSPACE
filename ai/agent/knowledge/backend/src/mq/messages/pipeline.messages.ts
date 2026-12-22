// 定义三类消息(RG/ES/KG) 的格式和类型接口
export type ReindexType = 'BY_DOC_IDS' | 'DELETE_BY_DOC_IDS';
export interface ReindexMessage {
  taskId: string;
  type: ReindexType;
  documentIds: string[];
}
export type SearchIndexType = 'INDEX' | 'DELETE';
export type KgBuilderType =
  'BUILD_ALL' | 'BUILD_BY_DOC_IDS' | 'DELETE_BY_DOC_IDS';
