<?php

namespace DataScope;

/** Validates the same deliberately small schema vocabulary used by TypeScript. */
final class Contracts
{
    public static function date($v)
    {
        if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $v, $m)) {
            return false;
        }
        return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
    }
    public static function cell($v, $column)
    {
        if ($v === null) {
            return $column->nullable;
        }
        if ($column->type === 'number') {
            return (is_int($v) || is_float($v)) && is_finite((float)$v);
        }
        if ($column->type === 'boolean') {
            return is_bool($v);
        }
        return is_string($v) && ($column->type !== 'date' || self::date($v));
    }
    public static function validate($kind, $value, $dataset = null)
    {
        $defs = json_decode(file_get_contents(dirname(__DIR__) . '/contracts/schema.json'));
        $errors = [];
        $add = static function ($path, $message) use (&$errors) {
            if (count($errors) < 100) {
                $errors[] = ['path' => $path, 'message' => __($message, 'datascope-wp')];
            }
        };
        $walk = function ($rule, $v, $path) use (&$walk, $defs, $add, &$errors) {
            if (count($errors) >= 100) {
                return;
            }
            if (isset($rule->{'$ref'})) {
                $walk($defs->{$rule->{'$ref'}}, $v, $path);
                return;
            }
            if (property_exists($rule, 'const') && $v !== $rule->const) {
                $add($path, 'Unsupported version.');
            }
            $type = $v === null ? 'null' : (is_object($v) ? 'object' : (is_array($v) ? 'array' : (is_bool($v) ? 'boolean' : (is_numeric($v) && !is_string($v) ? 'number' : 'string'))));
            if (isset($rule->type)) {
                $types = (array)$rule->type;
                if (!in_array($type, $types, true) && !(in_array('integer', $types, true) && is_int($v))) {
                    $add($path, 'Invalid type.');
                    return;
                }
            }
            if (isset($rule->enum) && !in_array($v, $rule->enum, true)) {
                $add($path, 'Unknown value.');
            }
            if ($type === 'number' && (!is_finite((float)$v) || (isset($rule->minimum) && $v < $rule->minimum) || (isset($rule->maximum) && $v > $rule->maximum))) {
                $add($path, 'Number outside range.');
            }
            if (is_string($v)) {
                $length = preg_match_all('/./us', $v);
                if ((isset($rule->minLength) && trim($v) === '') || (isset($rule->maxLength) && $length > $rule->maxLength) || (isset($rule->pattern) && !preg_match('~' . $rule->pattern . '~D', $v))) {
                    $add($path, 'Invalid string/identifier.');
                }
            }
            if (is_array($v)) {
                if (count($v) < ($rule->minItems ?? 0) || count($v) > ($rule->maxItems ?? PHP_INT_MAX)) {
                    $add($path, 'Invalid item count.');
                }
                if (isset($rule->items)) {
                    foreach ($v as $i => $item) {
                        $walk($rule->items, $item, "$path\x5b$i\x5d");
                    }
                }
            } elseif (is_object($v)) {
                foreach ($rule->required ?? [] as $key) {
                    if (!property_exists($v, $key)) {
                        $add("$path.$key", 'Required field.');
                    }
                }
                foreach ($v as $key => $item) {
                    if (isset($rule->properties->{$key})) {
                        $walk($rule->properties->{$key}, $item, "$path.$key");
                    } elseif (($rule->additionalProperties ?? true) === false) {
                        $add("$path.$key", 'Unknown field.');
                    } elseif (is_object($rule->additionalProperties ?? null)) {
                        $walk($rule->additionalProperties, $item, "$path.$key");
                    }
                }
            }
        };
        if (!isset($defs->{$kind})) {
            return [['path' => '$', 'message' => 'Unknown contract.']];
        }
        $walk($defs->{$kind}, $value, '$');
        if ($errors) {
            return $errors;
        }
        if ($kind === 'Dataset') {
            $ids = array_map(fn($c)=>$c->id, $value->columns);
            $invalidIds = [];
            foreach ($value->invalidCells ?? [] as $i => $c) {
                if (in_array($c->columnId, $invalidIds, true) || !in_array($c->columnId, $ids, true) || count(array_unique($c->rows)) !== count($c->rows)) {
                    $add("$.invalidCells[$i]", 'Invalid conversion provenance.');
                }
                $invalidIds[] = $c->columnId;
                foreach ($c->rows as $r) {
                    if ($r >= count($value->rows) || !property_exists($value->rows[$r], $c->columnId) || $value->rows[$r]->{$c->columnId} !== null) {
                        $add("$.invalidCells[$i]", 'Invalid conversion cell.');
                    }
                }
            }
            foreach ($value->preparation->operations ?? [] as $i => $op) {
                if (count(array_unique($op->columnIds)) !== count($op->columnIds) || ($op->op === 'deduplicate' ? count($op->columnIds) !== 0 : count($op->columnIds) === 0) || ($op->op === 'rename' ? count($op->columnIds) !== 1 || !isset($op->name) || trim($op->name) === '' : isset($op->name))) {
                    $add("$.preparation.operations[$i]", 'Invalid transformation.');
                }
            }
            $names = array_map(fn($c)=>$c->name, $value->columns);
            if (count(array_unique($ids)) !== count($ids)) {
                $add('$.columns', 'Duplicate column IDs.');
            }
            if (count(array_unique($names)) !== count($names)) {
                $add('$.columns', 'Duplicate column names.');
            }
            foreach ($value->rows as $i => $row) {
                if (count((array)$row) !== count($ids) || array_diff(array_keys((array)$row), $ids)) {
                    $add("$.rows[$i]", 'Column mismatch.');
                }
                foreach ($value->columns as $c) {
                    if (!property_exists($row, $c->id) || !self::cell($row->{$c->id}, $c)) {
                        $add("$.rows[$i].$c->id", 'Value does not match type/nullable.');
                    }
                }
                if (count($errors) >= 100) {
                    break;
                }
            }
        }
        if (in_array($kind, ['Filter','Aggregation','ChartConfig','Widget','DashboardConfig'], true)) {
            if (!$dataset) {
                return [['path' => '$', 'message' => 'Dataset is required for reference validation.']];
            }
            $columns = [];
            foreach ($dataset->columns as $c) {
                $columns[$c->id] = $c;
            }
            $col = function ($id, $path, $numeric = false) use ($columns, $add) {
                if (!$id || !isset($columns[$id])) {
                    $add($path, 'Unknown column.');
                } elseif ($numeric && $columns[$id]->type !== 'number') {
                    $add($path, 'Numeric column required.');
                }
            };
            $agg = function ($a, $p) use ($col) {
                if ($a->op !== 'count') {
                    $col($a->columnId ?? null, "$p.columnId", true);
                } elseif (isset($a->columnId)) {
                    $col($a->columnId, "$p.columnId");
                }
            };
            $chart = function ($c, $p) use ($col, $agg, $columns, $add) {
                if (isset($c->series)) {
                    $col($c->series, "$p.series");
                    if (!in_array($c->type, ['bar','line'], true)) {
                        $add("$p.series", 'Series requires bar/line.');
                    }
                }
                if (isset($c->bins) && $c->type !== 'histogram') {
                    $add("$p.bins", 'Bins require histogram.');
                }
                if ((isset($c->topN) || isset($c->other)) && $c->type !== 'bar') {
                    $add($p, 'Top N/Other require bar.');
                }
                if (!empty($c->other) && empty($c->topN)) {
                    $add("$p.other", 'Other requires Top N.');
                }
                if (isset($c->period) && ($c->type !== 'line' || ($columns[$c->x]->type ?? '') !== 'date')) {
                    $add("$p.period", 'Period requires date line.');
                }
                if ($c->type === 'bar' && ($columns[$c->x]->type ?? '') === 'number') {
                    $add("$p.x", 'Bar requires categorical axis.');
                }
                if (isset($c->y) && $c->type !== 'scatter') {
                    $col($c->y, "$p.y", true);
                }
                if (isset($c->aggregation) && !in_array($c->type, ['bar','line'], true)) {
                    $add("$p.aggregation", 'Aggregation not supported for this chart.');
                }
                $col($c->x, "$p.x", in_array($c->type, ['scatter','histogram'], true));
                if ($c->type === 'scatter') {
                    $col($c->y ?? null, "$p.y", true);
                }
                if (in_array($c->type, ['bar','line'], true)) {
                    if (!isset($c->aggregation)) {
                        $add("$p.aggregation", 'Aggregation required.');
                    } else {
                        $agg($c->aggregation, "$p.aggregation");
                    }
                }
                if ($c->type === 'line' && isset($columns[$c->x]) && !in_array($columns[$c->x]->type, ['number','date'], true)) {
                    $add("$p.x", 'Line requires date or number.');
                }
            };
            $widget = function ($w, $p) use ($chart, $agg, $add, $col) {
                if (isset($w->columns)) {
                    if (!in_array($w->kind, ['table','correlation'], true) || count(array_unique($w->columns)) !== count($w->columns)) {
                        $add("$p.columns", 'Invalid columns.');
                    }
                    foreach ($w->columns as $i => $column) {
                        $col($column, "$p.columns[$i]", $w->kind === 'correlation');
                    }
                }
                if ($w->kind === 'correlation' && count($w->columns ?? []) < 2) {
                    $add("$p.columns", 'Select two numeric columns.');
                }
                if ($w->kind !== 'chart' && isset($w->chart)) {
                    $add("$p.chart", 'Chart not supported for this widget.');
                }
                if ($w->kind !== 'kpi' && isset($w->aggregation)) {
                    $add("$p.aggregation", 'Aggregation not supported for this widget.');
                }
                if ($w->kind === 'chart') {
                    if (!isset($w->chart)) {
                        $add("$p.chart", 'Chart required.');
                    } else {
                        $chart($w->chart, "$p.chart");
                    }
                }
                if ($w->kind === 'kpi') {
                    if (!isset($w->aggregation)) {
                        $add("$p.aggregation", 'Aggregation required.');
                    } else {
                        $agg($w->aggregation, "$p.aggregation");
                    }
                }
            };
            $filter = function ($f, $p) use ($col, $columns, $add) {
                if ($f->op !== 'range' && (property_exists($f, 'min') || property_exists($f, 'max'))) {
                    $add($p, 'Bounds require range.');
                }
                if (!in_array($f->op, ['in','contains'], true) && property_exists($f, 'values')) {
                    $add("$p.values", 'Values not supported for this operator.');
                }
                $col($f->columnId, "$p.columnId");
                $c = $columns[$f->columnId] ?? null;
                if (!$c) {
                    return;
                }
                if ($f->op === 'in') {
                    $nullable = clone $c;
                    $nullable->nullable = true;
                    if (empty($f->values)) {
                        $add("$p.values", 'Values required.');
                    } else {
                        foreach ($f->values as $v) {
                            if (!self::cell($v, $nullable)) {
                                $add("$p.values", 'Values must match column type.');
                            }
                        }
                    }
                }
                if ($f->op === 'contains' && (!in_array($c->type, ['text','category'], true) || count($f->values ?? []) !== 1 || !is_string($f->values[0] ?? null))) {
                    $add("$p.values", 'Contains requires one string.');
                }
                if ($f->op === 'range' && (!in_array($c->type, ['number','date'], true) || !isset($f->min, $f->max) || !self::cell($f->min, $c) || !self::cell($f->max, $c) || $f->min > $f->max)) {
                    $add($p, 'Invalid range.');
                }
            };
            if ($kind === 'Aggregation') {
                $agg($value, '$');
            }
            if ($kind === 'ChartConfig') {
                $chart($value, '$');
            }
            if ($kind === 'Widget') {
                $widget($value, '$');
            }
            if ($kind === 'Filter') {
                $filter($value, '$');
            }
            if ($kind === 'DashboardConfig') {
                $ids = array_map(fn($w)=>$w->id, $value->widgets);
                if (count(array_unique($ids)) !== count($ids)) {
                    $add('$.widgets', 'Duplicate widget IDs.');
                }
                foreach ($value->widgets as $i => $w) {
                    $widget($w, "$.widgets[$i]");
                }
                foreach ($value->filters as $i => $f) {
                    $filter($f, "$.filters[$i]");
                }
            }
        }
        return $errors;
    }
}
