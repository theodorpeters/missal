import { inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { TranslocoService } from '@jsverse/transloco';

/** Beschriftungen des Material-Paginators in der aktuellen Sprache. */
@Injectable()
export class MissalPaginatorIntl extends MatPaginatorIntl {
  private readonly transloco = inject(TranslocoService);

  constructor() {
    super();
    this.transloco.langChanges$
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.update());
  }

  private update(): void {
    const t = (key: string) => this.transloco.translate(`common.${key}`);
    this.itemsPerPageLabel = t('itemsPerPage');
    this.firstPageLabel = t('firstPage');
    this.previousPageLabel = t('previousPage');
    this.nextPageLabel = t('nextPage');
    this.lastPageLabel = t('lastPage');
    this.changes.next();
  }

  override getRangeLabel = (
    page: number,
    pageSize: number,
    length: number,
  ): string => {
    const start = length === 0 ? 0 : page * pageSize + 1;
    const end = Math.min((page + 1) * pageSize, length);
    return this.transloco.translate('common.range', {
      start,
      end,
      total: length,
    });
  };
}
