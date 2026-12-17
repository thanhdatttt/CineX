import { Module } from '@nestjs/common';
import { CatalogueCache } from './catalogue-cache.service';

@Module({ providers: [CatalogueCache], exports: [CatalogueCache] })
export class CatalogueCacheModule {}
