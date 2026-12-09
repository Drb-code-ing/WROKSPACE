import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class FileParserService {
  constructor() {}
  private readonly logger = new Logger(FileParserService.name);

  async parse() {}
}
