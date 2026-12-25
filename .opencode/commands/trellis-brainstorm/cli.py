#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Trellis Brainstorm V2.0 - CLI Entry Point
extends & inherits trellis/brainstorm.md + Master Personas

Usage:
    python3 cli.py <topic>
    python3 cli.py "re-design: trellis-brainstorm V2.0"
"""

import argparse
import sys
import os
import yaml

from brainstorm_runner import BrainstormRunner


def main():
    parser = argparse.ArgumentParser(
        description="Trellis Brainstorm V2.0: Extend & Inherit + Master Personas"
    )
    parser.add_argument("topic", nargs="?", help="Topic to brainstorm about")

    args = parser.parse_args()

    if not args.topic:
        print("❌ 錯誤：需要指定主題")
        print("用法：python3 cli.py <主題>")
        sys.exit(1)

    print(f"🎯 開始 Brainstorm: {args.topic}")
    print("=" * 60)
    print()

    try:
        # Initialize runner
        runner = BrainstormRunner(
            topic=args.topic,
            project_root=os.environ.get(
                "PROJECT_ROOT",
                "/Users/cnliu/project_cn/github.work.neige-gazette/db/vendor/php.utils_db/trunk",
            ),
        )

        # Run full V2.0 flow
        runner.run()

        print()
        print("✅ Brainstorm 完成")
        return 0

    except Exception as e:
        print(f"❌ 錯誤：{e}")
        import traceback

        traceback.print_exc()
        return 1
    finally:
        print("\n---")
        print("提示：使用 /trellis:finish-work 完成任務後再提交")


if __name__ == "__main__":
    sys.exit(main())
