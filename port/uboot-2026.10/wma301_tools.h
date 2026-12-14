/* SPDX-License-Identifier: GPL-2.0 */
#ifndef WMA301_TOOLS_H
#define WMA301_TOOLS_H
#include <linux/types.h>
struct httpd_instance;
int wma301_ubi_env_guard(void);
int wma301_ubi_prune_legacy(void);
int wma301_allow_other_fw_enabled(void);
int wma301_other_fw_validate(const void *data, size_t size);
void wma301_tools_register_handlers(struct httpd_instance *inst);
#endif
