#!/usr/bin/env python3
"""同一英文方法：无索引与使用来源任务标题预建索引的对照。"""
import os

from run_cases import KIOSK, main


if __name__ == '__main__':
    main(KIOSK, 'original,auto_recall', os.environ.get('RECALL_REPEATS', '1'))
