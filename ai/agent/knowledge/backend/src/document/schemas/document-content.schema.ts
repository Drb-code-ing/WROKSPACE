// document collection 映射
import {
  // 字段，可以配置类型、默认值、是否必填、是否唯一、索引等
  Prop,
  // 类装饰器 orm 相当于entity
  Schema,
  // 工厂类，用于创建 schema 实例
  SchemaFactory,
} from '@nestjs/mongoose';
import {
  // 水合
  HydratedDocument,
  // 类型定义
  Types,
} from 'mongoose';

// schema 类 -> SchemaFactory -> schema 实例 -> injectable service 中 -> 类型是 DocumentContentDocument（水合后的文档实例 HydratedDocument）

@Schema({
  collection: 'documentContent', // 映射的集合
  timestamps: true, // 自动添加 createdAt 和 updatedAt 字段
  versionKey: false, // 禁用 __v 字段
})

// 文档内容实体 类
export class DocumentContent {
  _id: Types.ObjectId; // _id 对应一个Document

  // 文档ID 索引
  @Prop({ type: String, required: true, index: true })
  documentId: string;

  @Prop({ type: String, required: true, default: '' })
  content: string;

  @Prop({ type: Number, default: 0 })
  contentLength: number;

  @Prop({ type: String, default: '' })
  contentSummary: string;

  @Prop({ type: Number, default: 1 })
  version: number;

  @Prop({ type: Boolean, default: false })
  deleted: boolean;
}

// 文档内容实体 数据类型
export type DocumentContentDocument = HydratedDocument<DocumentContent>;

// 对应Schema 实例
export const DocumentContentSchema =
  SchemaFactory.createForClass(DocumentContent);
